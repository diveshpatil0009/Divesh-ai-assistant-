import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  Mic,
  Play,
  Square,
  Upload,
} from 'lucide-react';
import { VOICE_OPTIONS } from '../types/voice';
import type { CustomVoice, VoiceName } from '../types/voice';
import { formatDuration } from '../utils/pcm';

interface CustomVoiceCreatorProps {
  onSave: (voice: CustomVoice) => void;
  onCancel: () => void;
}

const MAX_RECORD_SECONDS = 15;

const SAMPLE_SCRIPT =
  'Hello, I am recording a quick voice sample so DIVESH AI can match my natural rhythm, warmth, and everyday pace.';

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio data.'));
    reader.readAsDataURL(blob);
  });
}

export function CustomVoiceCreator({ onSave, onCancel }: CustomVoiceCreatorProps) {
  const [name, setName] = useState('My Voice');
  const [baseVoice, setBaseVoice] = useState<VoiceName>('Zephyr');
  const [character, setCharacter] = useState('Warm and natural');
  const [tone, setTone] = useState('Everyday conversational cadence');
  const [stylePrompt, setStylePrompt] = useState(
    'Warm, relaxed, natural speaking voice with clear enunciation and steady conversational pacing',
  );
  const [vocalDirection, setVocalDirection] = useState(
    'Speak with a warm, unhurried conversational rhythm, natural pauses, and clear everyday phrasing.',
  );
  const [source, setSource] = useState<'recorded' | 'uploaded' | 'described'>('described');

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisNote, setAnalysisNote] = useState<string | null>(null);

  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopMeterAndStream = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopPreviewAudio = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
    }
    setIsPreviewPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      stopMeterAndStream();
      stopPreviewAudio();
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }
    };
  }, [recordedAudioUrl, stopMeterAndStream, stopPreviewAudio]);

  const analyzeAudioBlob = useCallback(
    async (blob: Blob, origin: 'recorded' | 'uploaded') => {
      setError(null);
      setAnalysisNote(null);
      setIsAnalyzing(true);
      try {
        const audioBase64 = await blobToBase64(blob);
        const mimeType = blob.type || 'audio/webm';
        const res = await fetch('/api/voices/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64, mimeType }),
        });
        const data = (await res.json()) as {
          baseVoice?: VoiceName;
          character?: string;
          tone?: string;
          stylePrompt?: string;
          vocalDirection?: string;
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || 'Could not analyze the audio sample.');
        }

        if (data.baseVoice) setBaseVoice(data.baseVoice);
        if (data.character) setCharacter(data.character);
        if (data.tone) setTone(data.tone);
        if (data.stylePrompt) setStylePrompt(data.stylePrompt);
        if (data.vocalDirection) setVocalDirection(data.vocalDirection);
        setSource(origin);
        setAnalysisNote(
          `Voice profile matched to ${data.baseVoice ?? 'Zephyr'} timbre. Preview it below or fine-tune any details.`,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to analyze voice sample.');
      } finally {
        setIsAnalyzing(false);
      }
    },
    [],
  );

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setIsRecording(false);
    stopMeterAndStream();
  }, [stopMeterAndStream]);

  const startRecording = useCallback(async () => {
    setError(null);
    setAnalysisNote(null);
    stopPreviewAudio();

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error(
          'Microphone recording is not supported in this browser. You can upload an audio clip or describe your voice below.',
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

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);

      const samples = new Uint8Array(new ArrayBuffer(256));
      const tickLevel = () => {
        analyser.getByteTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) {
          const v = (samples[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        setMicLevel(Math.min(1, rms * 4.5));
        rafRef.current = window.requestAnimationFrame(tickLevel);
      };
      tickLevel();

      const mimeType = pickSupportedRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        chunksRef.current = [];

        if (blob.size < 1000) {
          setError('Recording was too short. Please speak for at least 3 seconds.');
          return;
        }

        setRecordedAudioUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
        void analyzeAudioBlob(blob, 'recorded');
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordSeconds(0);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      stopMeterAndStream();
      setIsRecording(false);
      setError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow microphone access or upload an audio clip.'
          : err instanceof Error
            ? err.message
            : 'Could not start recording.',
      );
    }
  }, [analyzeAudioBlob, stopMeterAndStream, stopPreviewAudio, stopRecording]);

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 6 * 1024 * 1024) {
      setError('Audio file is too large. Please upload a clip under 6 MB.');
      return;
    }

    setRecordedAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    void analyzeAudioBlob(file, 'uploaded');
  };

  const handlePreviewVoice = async () => {
    if (isPreviewPlaying) {
      stopPreviewAudio();
      return;
    }
    setError(null);
    setIsPreviewLoading(true);
    try {
      const res = await fetch('/api/voices/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseVoice,
          voiceName: name.trim() || 'My Voice',
          stylePrompt: stylePrompt.trim(),
        }),
      });
      const data = (await res.json()) as {
        audio?: string;
        mimeType?: string;
        error?: string;
      };
      if (!res.ok || !data.audio) {
        throw new Error(data.error || 'Unable to generate voice preview.');
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audio}`);
      previewAudioRef.current = audio;
      audio.onended = () => {
        setIsPreviewPlaying(false);
        previewAudioRef.current = null;
      };
      audio.onerror = () => {
        setIsPreviewPlaying(false);
        previewAudioRef.current = null;
        setError('Preview audio playback failed.');
      };
      setIsPreviewPlaying(true);
      await audio.play();
    } catch (err) {
      setIsPreviewPlaying(false);
      setError(err instanceof Error ? err.message : 'Unable to preview voice.');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleSave = () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Please enter a name for your voice.');
      return;
    }
    stopPreviewAudio();
    const newVoice: CustomVoice = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName.slice(0, 40),
      baseVoice,
      character: character.trim().slice(0, 80) || 'Custom voice',
      tone: tone.trim().slice(0, 120) || 'Personalized conversational cadence',
      stylePrompt:
        stylePrompt.trim().slice(0, 280) || 'Warm, natural conversational voice',
      vocalDirection:
        vocalDirection.trim().slice(0, 800) ||
        stylePrompt.trim().slice(0, 800) ||
        'Speak naturally with clear, balanced pacing.',
      source,
      createdAt: new Date().toISOString(),
    };
    onSave(newVoice);
  };

  return (
    <div className="flex-1 overflow-y-auto cadence-scroll px-6 py-5 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            stopPreviewAudio();
            if (isRecording) stopRecording();
            onCancel();
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to voices</span>
        </button>
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Add your own voice
        </span>
      </div>

      {/* Step 1: Record or upload your voice sample */}
      <section className="pb-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            1. Capture your voice sample
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Record 5–15 seconds of your voice or upload a short clip. Cadence analyzes your pitch, rhythm, and speaking style automatically.
          </p>
        </div>

        <p className="text-xs italic leading-relaxed text-slate-600 dark:text-slate-300 px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
          “{SAMPLE_SCRIPT}”
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isRecording ? (
            <button
              type="button"
              onClick={() => void startRecording()}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{recordedAudioUrl ? 'Record again' : 'Record sample'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop recording</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={isRecording || isAnalyzing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload audio</span>
          </button>

          {isRecording && (
            <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 ml-auto">
              {formatDuration(recordSeconds)} / {formatDuration(MAX_RECORD_SECONDS)}
            </span>
          )}
        </div>

        {/* Live input level meter during recording */}
        {isRecording && (
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#2563EB] dark:bg-[#60A5FA] transition-[width] duration-75"
                style={{ width: `${Math.max(4, Math.round(micLevel * 100))}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Recording live — read the line above in your natural speaking voice.
            </p>
          </div>
        )}

        {isAnalyzing && (
          <div className="flex items-center gap-2 text-xs text-[#2563EB] dark:text-[#60A5FA]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Analyzing vocal timbre, pacing, and cadence…</span>
          </div>
        )}

        {recordedAudioUrl && !isRecording && (
          <audio controls src={recordedAudioUrl} className="w-full h-9" />
        )}

        {analysisNote && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
            {analysisNote}
          </p>
        )}
      </section>

      {/* Step 2: Customize voice details */}
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          2. Name and fine-tune your voice
        </h3>

        <div className="space-y-1.5">
          <label
            htmlFor="custom-voice-name"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Voice name
          </label>
          <input
            id="custom-voice-name"
            type="text"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., My Voice, Studio Host, Alex"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="custom-base-voice"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Base acoustic timbre
          </label>
          <select
            id="custom-base-voice"
            value={baseVoice}
            onChange={(e) => setBaseVoice(e.target.value as VoiceName)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA]"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} — {v.character}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="custom-voice-style"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Voice style & delivery description
          </label>
          <textarea
            id="custom-voice-style"
            rows={3}
            maxLength={280}
            value={stylePrompt}
            onChange={(e) => {
              setStylePrompt(e.target.value);
              if (source === 'described') {
                setVocalDirection(e.target.value);
              }
            }}
            placeholder="Describe pitch feel, warmth, speed, energy, or accent nuances..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B0F17] px-3 py-2 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] dark:focus:border-[#60A5FA] resize-y"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200"
          >
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-red-600 dark:text-red-400" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={isPreviewLoading || isRecording || isAnalyzing}
            onClick={() => void handlePreviewVoice()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPreviewLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isPreviewPlaying ? (
              <Square className="w-3 h-3 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>
              {isPreviewLoading
                ? 'Generating…'
                : isPreviewPlaying
                  ? 'Stop preview'
                  : 'Preview voice'}
            </span>
          </button>

          <button
            type="button"
            disabled={isRecording || isAnalyzing || !name.trim()}
            onClick={handleSave}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Save voice
          </button>
        </div>
      </section>
    </div>
  );
}
