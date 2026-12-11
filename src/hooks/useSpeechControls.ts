import { useCallback, useEffect, useRef, useState } from 'react';
import type { CustomVoice, DiveshSettings, VoiceName } from '../types/voice';
import { VOICE_OPTIONS } from '../types/voice';

interface SpeechRecognitionResultEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const LANG_TO_BCP47: Record<string, string> = {
  auto: 'en-US',
  en: 'en-US',
  hi: 'hi-IN',
  hinglish: 'en-IN',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  ja: 'ja-JP',
};

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#>~-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function useSpeechControls(
  settings: DiveshSettings,
  customVoices: CustomVoice[],
  onNotify: (msg: string, tone?: 'info' | 'error') => void,
) {
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isSpeechLoading, setIsSpeechLoading] = useState(false);
  const [isSpeechPaused, setIsSpeechPaused] = useState(false);
  const [isDictating, setIsDictating] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  // Load real browser SpeechSynthesis voices accurately
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        setBrowserVoices(list);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  // Sync volume & playback rate live when settings change
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.volume = Math.max(0, Math.min(1, settings.volume));
      audioElRef.current.playbackRate = Math.max(0.6, Math.min(1.8, settings.speechSpeed));
    }
  }, [settings.volume, settings.speechSpeed]);

  const stopSpeaking = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
    setIsSpeechLoading(false);
    setIsSpeechPaused(false);
  }, []);

  const pauseSpeaking = useCallback(() => {
    if (audioElRef.current && !audioElRef.current.paused) {
      audioElRef.current.pause();
      setIsSpeechPaused(true);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      window.speechSynthesis.speaking
    ) {
      window.speechSynthesis.pause();
      setIsSpeechPaused(true);
    }
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (audioElRef.current && audioElRef.current.paused) {
      void audioElRef.current.play();
      setIsSpeechPaused(false);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      window.speechSynthesis.paused
    ) {
      window.speechSynthesis.resume();
      setIsSpeechPaused(false);
    }
  }, []);

  const speakText = useCallback(
    async (text: string, messageId: string) => {
      const clean = stripMarkdownForSpeech(text).slice(0, 1100);
      if (!clean) return;

      // Toggle stop if clicking the already active message
      if (speakingMessageId === messageId && !isSpeechPaused) {
        stopSpeaking();
        return;
      }

      stopSpeaking();
      setSpeakingMessageId(messageId);

      // Browser SpeechSynthesis engine (supports native rate + pitch)
      if (settings.speechEngine === 'browser') {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          onNotify('Browser speech synthesis is unavailable. Switch to Gemini Voice Engine.', 'error');
          setSpeakingMessageId(null);
          return;
        }
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.rate = Math.max(0.6, Math.min(1.8, settings.speechSpeed));
        utterance.pitch = Math.max(0.6, Math.min(1.6, settings.speechPitch));
        utterance.volume = Math.max(0, Math.min(1, settings.volume));

        const chosenVoice = browserVoices.find((v) => v.voiceURI === settings.browserVoiceUri);
        if (chosenVoice) {
          utterance.voice = chosenVoice;
          utterance.lang = chosenVoice.lang;
        } else {
          utterance.lang = LANG_TO_BCP47[settings.language] || 'en-US';
        }

        utterance.onend = () => {
          setSpeakingMessageId(null);
          setIsSpeechPaused(false);
        };
        utterance.onerror = () => {
          setSpeakingMessageId(null);
          setIsSpeechPaused(false);
        };
        window.speechSynthesis.speak(utterance);
        return;
      }

      // Flagship Gemini 3.8 Flash TTS engine
      setIsSpeechLoading(true);
      try {
        const custom = customVoices.find((v) => v.id === settings.selectedVoiceId);
        const builtin = VOICE_OPTIONS.find((v) => v.name === settings.selectedVoiceId);
        const baseVoice: VoiceName = custom?.baseVoice ?? builtin?.name ?? 'Charon';
        const voiceName = custom?.name ?? builtin?.name ?? 'Charon';
        const stylePrompt =
          custom?.stylePrompt ??
          builtin?.stylePrompt ??
          'Deep, calm, intelligent futuristic assistant voice';

        const res = await fetch('/api/voices/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            baseVoice,
            voiceName,
            stylePrompt,
            sampleText: clean,
          }),
        });
        const data = (await res.json()) as { audio?: string; mimeType?: string; error?: string };
        if (!res.ok || !data.audio) {
          throw new Error(data.error || 'Voice synthesis failed.');
        }

        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audio}`);
        audio.volume = Math.max(0, Math.min(1, settings.volume));
        audio.playbackRate = Math.max(0.6, Math.min(1.8, settings.speechSpeed));
        audioElRef.current = audio;

        audio.onended = () => {
          audioElRef.current = null;
          setSpeakingMessageId(null);
          setIsSpeechPaused(false);
        };
        audio.onerror = () => {
          audioElRef.current = null;
          setSpeakingMessageId(null);
          setIsSpeechPaused(false);
          onNotify('Audio playback failed.', 'error');
        };

        setIsSpeechLoading(false);
        await audio.play();
      } catch (err) {
        setIsSpeechLoading(false);
        setSpeakingMessageId(null);
        onNotify(
          err instanceof Error ? err.message : 'Unable to synthesize speech.',
          'error',
        );
      }
    },
    [
      browserVoices,
      customVoices,
      isSpeechPaused,
      onNotify,
      settings.browserVoiceUri,
      settings.language,
      settings.selectedVoiceId,
      settings.speechEngine,
      settings.speechPitch,
      settings.speechSpeed,
      settings.volume,
      speakingMessageId,
      stopSpeaking,
    ],
  );

  // Real browser Speech-to-Text dictation into chat input
  const toggleDictation = useCallback(
    (onTranscript: (text: string, isFinal: boolean) => void) => {
      if (isDictating && recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
        setIsDictating(false);
        return;
      }

      const w = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstance;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
      };
      const RecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition;

      if (!RecognitionCtor) {
        onNotify(
          'Browser voice dictation is not supported here. Use Live Voice mode for real-time Gemini speech.',
          'error',
        );
        return;
      }

      try {
        const recognition = new RecognitionCtor();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = LANG_TO_BCP47[settings.language] || 'en-US';

        recognition.onresult = (event) => {
          let finalStr = '';
          let interimStr = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const part = event.results[i][0]?.transcript ?? '';
            if (event.results[i].isFinal) {
              finalStr += part;
            } else {
              interimStr += part;
            }
          }
          if (finalStr) {
            onTranscript(finalStr, true);
          } else if (interimStr) {
            onTranscript(interimStr, false);
          }
        };

        recognition.onerror = (event) => {
          setIsDictating(false);
          recognitionRef.current = null;
          if (event.error === 'not-allowed') {
            onNotify('Microphone permission denied for voice dictation.', 'error');
          } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
            onNotify(`Speech recognition error: ${event.error}`, 'error');
          }
        };

        recognition.onend = () => {
          setIsDictating(false);
          recognitionRef.current = null;
        };

        recognitionRef.current = recognition;
        setIsDictating(true);
        recognition.start();
      } catch {
        setIsDictating(false);
        onNotify('Could not start voice dictation.', 'error');
      }
    },
    [isDictating, onNotify, settings.language],
  );

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, [stopSpeaking]);

  return {
    browserVoices,
    speakingMessageId,
    isSpeechLoading,
    isSpeechPaused,
    isDictating,
    speakText,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
    toggleDictation,
  };
}
