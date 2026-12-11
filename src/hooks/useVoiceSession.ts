import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConnectionState,
  InputMode,
  ResponseMode,
  TranscriptEntry,
  VoiceName,
} from '../types/voice';
import {
  downsampleBuffer,
  float32ToPcm16Base64,
  formatClockTimestamp,
  pcm16Base64ToFloat32,
} from '../utils/pcm';

interface SessionOptions {
  voiceName: VoiceName;
  voiceDirection?: string;
  mode: ResponseMode;
  personality?: string;
  responseMode?: string;
  language?: string;
  systemInstruction: string;
  initialPrompt?: string;
}

interface ServerEvent {
  type:
    | 'ready'
    | 'audio'
    | 'inputTranscript'
    | 'outputTranscript'
    | 'interrupted'
    | 'turnComplete'
    | 'interactionStatus'
    | 'error'
    | 'closed';
  data?: string;
  text?: string;
  status?: 'in_progress' | 'idle';
  message?: string;
  reason?: string;
}

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

const WORKLET_SOURCE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(2048);
    this._offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    let readIdx = 0;
    while (readIdx < channel.length) {
      const space = this._buffer.length - this._offset;
      const toCopy = Math.min(space, channel.length - readIdx);
      this._buffer.set(channel.subarray(readIdx, readIdx + toCopy), this._offset);
      this._offset += toCopy;
      readIdx += toCopy;
      if (this._offset >= this._buffer.length) {
        const chunk = this._buffer.slice(0);
        this.port.postMessage(chunk, [chunk.buffer]);
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

function mergeTranscriptChunk(existing: string, incoming: string): string {
  const cleanedIncoming = incoming.replace(/\s+/g, ' ');
  if (!existing) return cleanedIncoming.trimStart();
  if (!cleanedIncoming.trim()) return existing;
  // Avoid double spaces while preserving natural word spacing from incremental chunks
  const needsSpace =
    !existing.endsWith(' ') &&
    !cleanedIncoming.startsWith(' ') &&
    !/^[.,!?;:'")\]}]/.test(cleanedIncoming);
  return `${existing}${needsSpace ? ' ' : ''}${cleanedIncoming}`;
}

export function useVoiceSession(inputMode: InputMode) {
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [volume, setVolume] = useState(0.95);
  const [isPttActive, setIsPttActive] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Refs accessed inside real-time audio & WebSocket callbacks (prevents stale closures)
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);

  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const isReadyRef = useRef<boolean>(false);
  const isMutedRef = useRef<boolean>(isMuted);
  const inputModeRef = useRef<InputMode>(inputMode);
  const isPttActiveRef = useRef<boolean>(isPttActive);
  const isModelThinkingRef = useRef<boolean>(false);
  const pendingInitialPromptRef = useRef<string | null>(null);
  const intentionalCloseRef = useRef<boolean>(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    inputModeRef.current = inputMode;
  }, [inputMode]);

  useEffect(() => {
    isPttActiveRef.current = isPttActive;
  }, [isPttActive]);

  useEffect(() => {
    if (outputGainRef.current && outputAudioCtxRef.current) {
      const target = isSpeakerMuted ? 0 : volume;
      outputGainRef.current.gain.setTargetAtTime(
        target,
        outputAudioCtxRef.current.currentTime,
        0.02,
      );
    }
  }, [volume, isSpeakerMuted]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearPlaybackQueue = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Source may already be stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const finalizeDrafts = useCallback(() => {
    setTranscript((prev) =>
      prev.map((item) => (item.isFinal ? item : { ...item, isFinal: true })),
    );
  }, []);

  const appendTranscriptDelta = useCallback((role: 'user' | 'assistant', chunk: string) => {
    if (!chunk) return;
    setTranscript((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];

      if (last && last.role === role && !last.isFinal) {
        next[next.length - 1] = {
          ...last,
          text: mergeTranscriptChunk(last.text, chunk),
        };
        return next;
      }

      // Finalize any opposite-role open draft before starting this turn
      for (let i = next.length - 1; i >= 0; i--) {
        if (!next[i].isFinal) {
          next[i] = { ...next[i], isFinal: true };
        }
      }

      const trimmed = chunk.trimStart();
      if (!trimmed) return next;

      next.push({
        id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role,
        text: trimmed,
        timestamp: formatClockTimestamp(),
        isFinal: false,
      });
      return next;
    });
  }, []);

  const scheduleAudioChunk = useCallback((base64Pcm: string) => {
    const ctx = outputAudioCtxRef.current;
    const gainNode = outputGainRef.current;
    if (!ctx || !gainNode) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const float32 = pcm16Base64ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gainNode);

    const now = ctx.currentTime;
    const startTime =
      nextStartTimeRef.current > now ? nextStartTimeRef.current : now + 0.015;
    source.start(startTime);
    nextStartTimeRef.current = startTime + buffer.duration;

    activeSourcesRef.current.add(source);
    setConnectionState('speaking');

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && isReadyRef.current) {
        setConnectionState(isModelThinkingRef.current ? 'thinking' : 'listening');
      }
    };
  }, []);

  const teardownAudio = useCallback(() => {
    clearPlaybackQueue();

    if (workletNodeRef.current) {
      workletNodeRef.current.port.onmessage = null;
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }
    if (scriptNodeRef.current) {
      scriptNodeRef.current.onaudioprocess = null;
      scriptNodeRef.current.disconnect();
      scriptNodeRef.current = null;
    }
    if (workletUrlRef.current) {
      URL.revokeObjectURL(workletUrlRef.current);
      workletUrlRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;
    outputGainRef.current = null;
  }, [clearPlaybackQueue]);

  const disconnect = useCallback(() => {
    intentionalCloseRef.current = true;
    isReadyRef.current = false;
    isModelThinkingRef.current = false;
    pendingInitialPromptRef.current = null;
    stopTimer();
    finalizeDrafts();

    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'stop' }));
        }
        ws.close();
      } catch {
        // Ignore close errors
      }
    }

    teardownAudio();
    setIsPttActive(false);
    setConnectionState('idle');
  }, [finalizeDrafts, stopTimer, teardownAudio]);

  const connect = useCallback(
    async (options: SessionOptions) => {
      // Tear down any existing session cleanly before starting
      if (wsRef.current || inputAudioCtxRef.current || outputAudioCtxRef.current) {
        disconnect();
      }

      setErrorMessage(null);
      setConnectionState('connecting');
      setElapsedSeconds(0);
      intentionalCloseRef.current = false;
      isReadyRef.current = false;
      isModelThinkingRef.current = false;
      pendingInitialPromptRef.current = options.initialPrompt?.trim() || null;

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            'Your browser does not support microphone capture. Please use a modern browser with HTTPS enabled.',
          );
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        mediaStreamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: INPUT_SAMPLE_RATE });
        const outputCtx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
        inputAudioCtxRef.current = inputCtx;
        outputAudioCtxRef.current = outputCtx;

        if (inputCtx.state === 'suspended') await inputCtx.resume();
        if (outputCtx.state === 'suspended') await outputCtx.resume();

        // Output playback chain: source -> gainNode -> outputAnalyser -> destination
        const gainNode = outputCtx.createGain();
        gainNode.gain.value = isSpeakerMuted ? 0 : volume;
        const outputAnalyser = outputCtx.createAnalyser();
        outputAnalyser.fftSize = 256;
        outputAnalyser.smoothingTimeConstant = 0.76;
        gainNode.connect(outputAnalyser);
        outputAnalyser.connect(outputCtx.destination);
        outputGainRef.current = gainNode;
        outputAnalyserRef.current = outputAnalyser;

        // Input capture chain: mic -> inputAnalyser -> worklet/scriptProcessor -> silent sink
        const source = inputCtx.createMediaStreamSource(stream);
        const inputAnalyser = inputCtx.createAnalyser();
        inputAnalyser.fftSize = 256;
        inputAnalyser.smoothingTimeConstant = 0.78;
        source.connect(inputAnalyser);
        inputAnalyserRef.current = inputAnalyser;

        const silentSink = inputCtx.createGain();
        silentSink.gain.value = 0;
        silentSink.connect(inputCtx.destination);

        const handleCapturedFloat32 = (samples: Float32Array) => {
          const ws = wsRef.current;
          if (!ws || ws.readyState !== WebSocket.OPEN || !isReadyRef.current) return;
          if (isMutedRef.current) return;
          if (inputModeRef.current === 'push-to-talk' && !isPttActiveRef.current) return;

          const resampled = downsampleBuffer(samples, inputCtx.sampleRate, INPUT_SAMPLE_RATE);
          const base64 = float32ToPcm16Base64(resampled);
          ws.send(JSON.stringify({ type: 'audio', data: base64 }));
        };

        let usingWorklet = false;
        if (typeof AudioWorkletNode !== 'undefined' && inputCtx.audioWorklet) {
          try {
            const blob = new Blob([WORKLET_SOURCE], { type: 'application/javascript' });
            const url = URL.createObjectURL(blob);
            workletUrlRef.current = url;
            await inputCtx.audioWorklet.addModule(url);
            const workletNode = new AudioWorkletNode(inputCtx, 'pcm-capture-processor');
            workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
              if (event.data) {
                handleCapturedFloat32(event.data);
              }
            };
            inputAnalyser.connect(workletNode);
            workletNode.connect(silentSink);
            workletNodeRef.current = workletNode;
            usingWorklet = true;
          } catch {
            // Fall back smoothly to ScriptProcessorNode if worklets are restricted
            usingWorklet = false;
          }
        }

        if (!usingWorklet) {
          const processor = inputCtx.createScriptProcessor(2048, 1, 1);
          processor.onaudioprocess = (event) => {
            const channel = event.inputBuffer.getChannelData(0);
            handleCapturedFloat32(channel);
          };
          inputAnalyser.connect(processor);
          processor.connect(silentSink);
          scriptNodeRef.current = processor;
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'start',
              voiceName: options.voiceName,
              voiceDirection: options.voiceDirection,
              mode: options.mode,
              personality: options.personality,
              responseMode: options.responseMode,
              language: options.language,
              systemInstruction: options.systemInstruction,
            }),
          );
        };

        ws.onmessage = (event) => {
          let payload: ServerEvent;
          try {
            payload = JSON.parse(event.data as string) as ServerEvent;
          } catch {
            return;
          }

          switch (payload.type) {
            case 'ready': {
              isReadyRef.current = true;
              setConnectionState('listening');
              stopTimer();
              timerRef.current = window.setInterval(() => {
                setElapsedSeconds((s) => s + 1);
              }, 1000);

              if (pendingInitialPromptRef.current && ws.readyState === WebSocket.OPEN) {
                const promptText = pendingInitialPromptRef.current;
                pendingInitialPromptRef.current = null;
                setTranscript((prev) => [
                  ...prev.map((item) => (item.isFinal ? item : { ...item, isFinal: true })),
                  {
                    id: `user-${Date.now()}`,
                    role: 'user',
                    text: promptText,
                    timestamp: formatClockTimestamp(),
                    isFinal: true,
                  },
                ]);
                ws.send(JSON.stringify({ type: 'text', text: promptText }));
                setConnectionState('thinking');
              }
              break;
            }
            case 'audio': {
              if (payload.data) {
                scheduleAudioChunk(payload.data);
              }
              break;
            }
            case 'inputTranscript': {
              if (payload.text) {
                appendTranscriptDelta('user', payload.text);
              }
              break;
            }
            case 'outputTranscript': {
              if (payload.text) {
                appendTranscriptDelta('assistant', payload.text);
              }
              break;
            }
            case 'interrupted': {
              clearPlaybackQueue();
              isModelThinkingRef.current = false;
              finalizeDrafts();
              if (isReadyRef.current) {
                setConnectionState('listening');
              }
              break;
            }
            case 'turnComplete': {
              finalizeDrafts();
              if (activeSourcesRef.current.size === 0 && isReadyRef.current) {
                setConnectionState(isModelThinkingRef.current ? 'thinking' : 'listening');
              }
              break;
            }
            case 'interactionStatus': {
              const inProgress = payload.status === 'in_progress';
              isModelThinkingRef.current = inProgress;
              if (activeSourcesRef.current.size === 0 && isReadyRef.current) {
                setConnectionState(inProgress ? 'thinking' : 'listening');
              }
              break;
            }
            case 'error': {
              isReadyRef.current = false;
              stopTimer();
              teardownAudio();
              setErrorMessage(
                payload.message || 'The live voice connection encountered an error.',
              );
              setConnectionState('error');
              break;
            }
            case 'closed': {
              if (!intentionalCloseRef.current && isReadyRef.current) {
                isReadyRef.current = false;
                stopTimer();
                teardownAudio();
                finalizeDrafts();
                if (payload.reason) {
                  setErrorMessage(`Session ended: ${payload.reason}`);
                  setConnectionState('error');
                } else {
                  setConnectionState('idle');
                }
              }
              break;
            }
          }
        };

        ws.onerror = () => {
          if (!intentionalCloseRef.current) {
            isReadyRef.current = false;
            stopTimer();
            teardownAudio();
            setErrorMessage(
              'Unable to reach the live voice server. Please check your connection and try again.',
            );
            setConnectionState('error');
          }
        };

        ws.onclose = () => {
          if (!intentionalCloseRef.current && isReadyRef.current) {
            isReadyRef.current = false;
            stopTimer();
            teardownAudio();
            finalizeDrafts();
            setConnectionState('idle');
          }
        };
      } catch (err) {
        teardownAudio();
        stopTimer();
        const message =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Allow microphone access in your browser settings to talk.'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? 'No microphone was detected on this device. Connect a microphone and try again.'
              : err instanceof Error
                ? err.message
                : 'Failed to start the live voice session.';
        setErrorMessage(message);
        setConnectionState('error');
      }
    },
    [
      appendTranscriptDelta,
      clearPlaybackQueue,
      disconnect,
      finalizeDrafts,
      isSpeakerMuted,
      scheduleAudioChunk,
      stopTimer,
      teardownAudio,
      volume,
    ],
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (next && wsRef.current?.readyState === WebSocket.OPEN && isReadyRef.current) {
        wsRef.current.send(JSON.stringify({ type: 'audioStreamEnd' }));
      }
      return next;
    });
  }, []);

  const setPttPressed = useCallback((pressed: boolean) => {
    setIsPttActive((prev) => {
      if (prev === pressed) return prev;
      if (!pressed && wsRef.current?.readyState === WebSocket.OPEN && isReadyRef.current) {
        wsRef.current.send(JSON.stringify({ type: 'audioStreamEnd' }));
      }
      return pressed;
    });
  }, []);

  const interrupt = useCallback(() => {
    clearPlaybackQueue();
    isModelThinkingRef.current = false;
    finalizeDrafts();
    if (isReadyRef.current) {
      setConnectionState('listening');
    }
  }, [clearPlaybackQueue, finalizeDrafts]);

  const sendTextMessage = useCallback(
    (text: string): boolean => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !isReadyRef.current) {
        return false;
      }

      clearPlaybackQueue();
      setTranscript((prev) => [
        ...prev.map((item) => (item.isFinal ? item : { ...item, isFinal: true })),
        {
          id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'user',
          text: trimmed,
          timestamp: formatClockTimestamp(),
          isFinal: true,
        },
      ]);
      ws.send(JSON.stringify({ type: 'text', text: trimmed }));
      setConnectionState('thinking');
      return true;
    },
    [clearPlaybackQueue],
  );

  const clearTranscript = useCallback(() => {
    setTranscript([]);
  }, []);

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return {
    connectionState,
    isMuted,
    isSpeakerMuted,
    volume,
    isPttActive,
    errorMessage,
    transcript,
    elapsedSeconds,
    inputAnalyserRef,
    outputAnalyserRef,
    connect,
    disconnect,
    toggleMute,
    setIsSpeakerMuted,
    setVolume,
    setPttPressed,
    interrupt,
    sendTextMessage,
    clearTranscript,
    dismissError: () => {
      setErrorMessage(null);
      if (connectionState === 'error') {
        setConnectionState('idle');
      }
    },
  };
}
