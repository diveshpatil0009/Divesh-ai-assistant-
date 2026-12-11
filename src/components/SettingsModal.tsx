import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Check,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  CHAT_RESPONSE_MODES,
  DEFAULT_SETTINGS,
  LANGUAGE_OPTIONS,
  PERSONALITY_OPTIONS,
  VOICE_OPTIONS,
} from '../types/voice';
import type {
  AnimationIntensity,
  CustomVoice,
  DiveshSettings,
  HudTheme,
  VoiceName,
} from '../types/voice';
import { CustomVoiceCreator } from './CustomVoiceCreator';
import { DiveshLogo } from './DiveshLogo';

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'voice' | 'intelligence' | 'appearance' | 'privacy';
  settings: DiveshSettings;
  customVoices: CustomVoice[];
  browserVoices: SpeechSynthesisVoice[];
  isSpeaking: boolean;
  isSpeechPaused: boolean;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;
  onUpdateSettings: (patch: Partial<DiveshSettings>) => void;
  onSaveCustomVoice: (voice: CustomVoice) => void;
  onDeleteCustomVoice: (id: string) => void;
  onReplayBoot: () => void;
  onClearAllConversations: () => void;
  onClearCustomVoices: () => void;
  onRestoreDefaults: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
  onClose: () => void;
}

type SettingsTab = 'voice' | 'intelligence' | 'appearance' | 'privacy';

export function SettingsModal({
  open,
  initialTab = 'voice',
  settings,
  customVoices,
  browserVoices,
  isSpeaking,
  isSpeechPaused,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onUpdateSettings,
  onSaveCustomVoice,
  onDeleteCustomVoice,
  onReplayBoot,
  onClearAllConversations,
  onClearCustomVoices,
  onRestoreDefaults,
  onNotify,
  onClose,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [creatingVoice, setCreatingVoice] = useState(false);
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'prompt'>('unknown');
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [previewPlayingId, setPreviewPlayingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setCreatingVoice(false);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((res) => {
          setMicPermission(res.state);
          res.onchange = () => setMicPermission(res.state);
        })
        .catch(() => setMicPermission('unknown'));
    }
  }, [open]);

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPreviewPlayingId(null);
  };

  useEffect(() => {
    if (!open) stopPreview();
  }, [open]);

  const handleRequestMic = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      onNotify('Microphone permission granted.');
    } catch {
      setMicPermission('denied');
      onNotify('Microphone permission was denied in browser settings.', 'error');
    }
  };

  const handlePreviewGeminiVoice = async (
    id: string,
    baseVoice: VoiceName,
    voiceName: string,
    stylePrompt: string,
  ) => {
    if (previewPlayingId === id) {
      stopPreview();
      return;
    }
    stopPreview();
    setPreviewLoadingId(id);
    try {
      const res = await fetch('/api/voices/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseVoice, voiceName, stylePrompt }),
      });
      const data = (await res.json()) as { audio?: string; mimeType?: string; error?: string };
      if (!res.ok || !data.audio) {
        throw new Error(data.error || 'Voice preview failed.');
      }
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audio}`);
      audio.volume = settings.volume;
      audio.playbackRate = settings.speechSpeed;
      previewAudioRef.current = audio;
      audio.onended = () => {
        setPreviewPlayingId(null);
        previewAudioRef.current = null;
      };
      audio.onerror = () => {
        setPreviewPlayingId(null);
        previewAudioRef.current = null;
        onNotify('Could not play preview audio.', 'error');
      };
      setPreviewPlayingId(id);
      await audio.play();
    } catch (err) {
      setPreviewPlayingId(null);
      onNotify(err instanceof Error ? err.message : 'Preview unavailable.', 'error');
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handlePreviewBrowserVoice = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onNotify('Browser SpeechSynthesis is not supported.', 'error');
      return;
    }
    stopPreview();
    const utterance = new SpeechSynthesisUtterance(
      'Hello, I am DIVESH AI, created and developed by Divesh. Your intelligent assistant is online.',
    );
    utterance.rate = settings.speechSpeed;
    utterance.pitch = settings.speechPitch;
    utterance.volume = settings.volume;
    const match = browserVoices.find((v) => v.voiceURI === settings.browserVoiceUri);
    if (match) {
      utterance.voice = match;
      utterance.lang = match.lang;
    }
    utterance.onend = () => setPreviewPlayingId(null);
    setPreviewPlayingId('browser-preview');
    window.speechSynthesis.speak(utterance);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="DIVESH AI Settings and Voice Studio"
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hud-glass w-full max-w-4xl max-h-[90vh] rounded-2xl overflow-hidden flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-cyan-400/15">
          <div className="flex items-center gap-3 min-w-0">
            <DiveshLogo size="sm" showText={true} />
            <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
              /
            </span>
            <span className="text-xs font-medium text-slate-300 hidden sm:inline">
              Settings & Voice Studio
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Layout */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Left Navigation */}
          <nav className="md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-cyan-400/15 p-3 flex md:flex-col gap-1 overflow-x-auto">
            {(
              [
                { id: 'voice', label: 'Voice Studio', icon: Volume2 },
                { id: 'intelligence', label: 'AI Intelligence', icon: Brain },
                { id: 'appearance', label: 'Motion & HUD', icon: Sparkles },
                { id: 'privacy', label: 'Memory & Privacy', icon: Shield },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setCreatingVoice(false);
                  }}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="hidden md:block mt-auto pt-4 border-t border-cyan-400/10 px-2 space-y-1">
              <p className="text-[11px] font-semibold tracking-wider text-slate-300">
                DIVESH AI
              </p>
              <p className="text-[11px] text-slate-500">Designed & Developed by Divesh</p>
            </div>
          </nav>

          {/* Right Content */}
          <div className="flex-1 min-h-0 overflow-y-auto cadence-scroll p-6">
            {/* TAB 1: VOICE STUDIO */}
            {tab === 'voice' && (
              creatingVoice ? (
                <CustomVoiceCreator
                  onSave={(voice) => {
                    onSaveCustomVoice(voice);
                    setCreatingVoice(false);
                    onNotify(`Saved custom voice "${voice.name}".`);
                  }}
                  onCancel={() => setCreatingVoice(false)}
                />
              ) : (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-white">
                        Voice Studio
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Configure speech engine, built-in male/female voices, custom voices, speed, pitch, and playback.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreatingVoice(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-[#030712] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add your own voice</span>
                    </button>
                  </div>

                  {/* Active Playback Controls Bar */}
                  {isSpeaking && (
                    <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-cyan-500/10 border border-cyan-400/30">
                      <span className="text-xs font-medium text-cyan-200">
                        {isSpeechPaused ? 'Speech paused' : 'DIVESH AI is speaking'}
                      </span>
                      <div className="flex items-center gap-2">
                        {isSpeechPaused ? (
                          <button
                            type="button"
                            onClick={onResumeSpeech}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500/20 text-cyan-100 text-xs cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>Resume</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onPauseSpeech}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500/20 text-cyan-100 text-xs cursor-pointer"
                          >
                            <Pause className="w-3 h-3" />
                            <span>Pause</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onStopSpeech}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-500/20 text-red-200 text-xs cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Speech Engine Selector */}
                  <div className="space-y-2">
                    <span className="block text-xs font-semibold text-slate-300">
                      Speech synthesis engine
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ speechEngine: 'gemini' })}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          settings.speechEngine === 'gemini'
                            ? 'border-cyan-400/50 bg-cyan-500/10 text-white'
                            : 'border-cyan-400/15 bg-[#060E1F] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <div className="text-xs font-semibold">Gemini Neural Voices</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Studio-grade male, female & custom voices (Live + Read-Aloud).
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (browserVoices.length === 0) {
                            onNotify('No system browser speech voices detected on this device.', 'error');
                            return;
                          }
                          onUpdateSettings({
                            speechEngine: 'browser',
                            browserVoiceUri: settings.browserVoiceUri || browserVoices[0].voiceURI,
                          });
                        }}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          settings.speechEngine === 'browser'
                            ? 'border-cyan-400/50 bg-cyan-500/10 text-white'
                            : 'border-cyan-400/15 bg-[#060E1F] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <div className="text-xs font-semibold">
                          Browser Speech ({browserVoices.length} available)
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Instant local speech with pitch & speed controls.
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Browser Voice Picker (only when browser engine active and voices exist) */}
                  {settings.speechEngine === 'browser' && browserVoices.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="browser-voice-select"
                          className="text-xs font-semibold text-slate-300"
                        >
                          Available device voice
                        </label>
                        <button
                          type="button"
                          onClick={handlePreviewBrowserVoice}
                          className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>Preview voice</span>
                        </button>
                      </div>
                      <select
                        id="browser-voice-select"
                        value={settings.browserVoiceUri}
                        onChange={(e) => onUpdateSettings({ browserVoiceUri: e.target.value })}
                        className="w-full rounded-lg bg-[#050B18] border border-cyan-400/20 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400/60"
                      >
                        {browserVoices.map((v) => (
                          <option key={v.voiceURI} value={v.voiceURI}>
                            {v.name} ({v.lang})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Custom Voices List */}
                  {customVoices.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-cyan-200">Your custom voices</h3>
                      <div className="divide-y divide-cyan-400/10 rounded-xl border border-cyan-400/15 bg-[#060E1F] overflow-hidden">
                        {customVoices.map((v) => {
                          const selected =
                            settings.speechEngine === 'gemini' && settings.selectedVoiceId === v.id;
                          const loading = previewLoadingId === v.id;
                          const playing = previewPlayingId === v.id;
                          return (
                            <div
                              key={v.id}
                              className={`flex items-center justify-between gap-3 px-4 py-3 ${
                                selected ? 'bg-cyan-500/10' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({
                                    speechEngine: 'gemini',
                                    selectedVoiceId: v.id,
                                  })
                                }
                                className="flex-1 min-w-0 text-left cursor-pointer"
                              >
                                <div className="flex items-baseline gap-2">
                                  <span className="text-sm font-semibold text-white truncate">
                                    {v.name}
                                  </span>
                                  <span className="text-[11px] text-cyan-300/80">
                                    Base: {v.baseVoice}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-400 truncate mt-0.5">
                                  {v.character} · {v.tone}
                                </p>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handlePreviewGeminiVoice(
                                      v.id,
                                      v.baseVoice,
                                      v.name,
                                      v.stylePrompt,
                                    )
                                  }
                                  className="p-2 rounded-md text-slate-300 hover:text-cyan-200 hover:bg-white/5 cursor-pointer"
                                  title="Preview voice"
                                >
                                  {loading ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : playing ? (
                                    <Square className="w-3 h-3 fill-current text-cyan-300" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteCustomVoice(v.id)}
                                  className="p-2 rounded-md text-slate-400 hover:text-red-400 hover:bg-white/5 cursor-pointer"
                                  title="Delete custom voice"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                                {selected && <Check className="w-4 h-4 text-cyan-300" />}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Built-in Male & Female Gemini Neural Voices */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-slate-300">
                      Built-in Neural Voices (Male & Female)
                    </h3>
                    <div className="divide-y divide-cyan-400/10 rounded-xl border border-cyan-400/15 bg-[#060E1F] overflow-hidden">
                      {VOICE_OPTIONS.map((v) => {
                        const selected =
                          settings.speechEngine === 'gemini' && settings.selectedVoiceId === v.name;
                        const loading = previewLoadingId === v.name;
                        const playing = previewPlayingId === v.name;
                        return (
                          <div
                            key={v.name}
                            className={`flex items-center justify-between gap-3 px-4 py-3 ${
                              selected ? 'bg-cyan-500/10' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSettings({
                                  speechEngine: 'gemini',
                                  selectedVoiceId: v.name,
                                })
                              }
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span className="text-sm font-semibold text-white">{v.name}</span>
                                <span className="text-[11px] text-cyan-300/90">{v.gender}</span>
                                <span className="text-slate-600" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-[11px] text-slate-400">{v.accent}</span>
                              </div>
                              <p className="text-xs text-slate-400 mt-0.5">
                                {v.character} — {v.tone}
                              </p>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  void handlePreviewGeminiVoice(
                                    v.name,
                                    v.name,
                                    v.name,
                                    v.stylePrompt,
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs text-slate-300 hover:text-cyan-200 hover:bg-white/5 cursor-pointer"
                              >
                                {loading ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : playing ? (
                                  <Square className="w-3 h-3 fill-current text-cyan-300" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                                <span>{playing ? 'Stop' : 'Preview'}</span>
                              </button>
                              {selected && <Check className="w-4 h-4 text-cyan-300" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Speed, Pitch, Volume & Live Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">Speech speed</span>
                        <span className="font-mono tabular-nums text-cyan-300">
                          {settings.speechSpeed.toFixed(2)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.6}
                        max={1.8}
                        step={0.05}
                        value={settings.speechSpeed}
                        onChange={(e) =>
                          onUpdateSettings({ speechSpeed: Number(e.target.value) })
                        }
                        className="w-full accent-cyan-400 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">
                          Pitch {settings.speechEngine !== 'browser' ? '(Browser only)' : ''}
                        </span>
                        <span className="font-mono tabular-nums text-cyan-300">
                          {settings.speechPitch.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.6}
                        max={1.6}
                        step={0.05}
                        disabled={settings.speechEngine !== 'browser'}
                        value={settings.speechPitch}
                        onChange={(e) =>
                          onUpdateSettings({ speechPitch: Number(e.target.value) })
                        }
                        className="w-full accent-cyan-400 disabled:opacity-35 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">Volume</span>
                        <span className="font-mono tabular-nums text-cyan-300">
                          {Math.round(settings.volume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={settings.volume}
                        onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
                        className="w-full accent-cyan-400 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Live Voice & Mic Permission Settings */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-cyan-400/15">
                    <div className="space-y-2">
                      <span className="block text-xs font-semibold text-slate-300">
                        Live conversation mode
                      </span>
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#050B18] border border-cyan-400/15">
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ inputMode: 'hands-free' })}
                          className={`py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                            settings.inputMode === 'hands-free'
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Continuous
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ inputMode: 'push-to-talk' })}
                          className={`py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                            settings.inputMode === 'push-to-talk'
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Push-to-talk
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="block text-xs font-semibold text-slate-300">
                        Microphone permission
                      </span>
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#050B18] border border-cyan-400/15 text-xs">
                        <span className="capitalize text-slate-300">Status: {micPermission}</span>
                        <button
                          type="button"
                          onClick={() => void handleRequestMic()}
                          className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-medium cursor-pointer"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Verify mic</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-4 py-2 text-xs text-slate-300 cursor-pointer">
                    <span>Automatically speak DIVESH AI chat replies aloud</span>
                    <input
                      type="checkbox"
                      checked={settings.autoSpeakReplies}
                      onChange={(e) => onUpdateSettings({ autoSpeakReplies: e.target.checked })}
                      className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
                    />
                  </label>
                </div>
              )
            )}

            {/* TAB 2: AI INTELLIGENCE */}
            {tab === 'intelligence' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    AI Intelligence & Personality
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Configure how DIVESH AI reasons, explains, and communicates across languages.
                  </p>
                </div>

                {/* Official Permanent Identity */}
                <div className="p-4 rounded-xl border border-cyan-400/25 bg-cyan-500/[0.06] space-y-1">
                  <div className="text-xs font-semibold tracking-wider text-cyan-300">
                    OFFICIAL SYSTEM IDENTITY
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    DIVESH AI — Personal Artificial Intelligence Assistant created and developed by Divesh. Permanent identity and creator recognition are active across all chat and live voice sessions.
                  </p>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-300">AI Personality</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {PERSONALITY_OPTIONS.map((p) => {
                      const active = settings.personality === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onUpdateSettings({ personality: p.id })}
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-cyan-400/50 bg-cyan-500/12 text-white'
                              : 'border-cyan-400/15 bg-[#060E1F] text-slate-300 hover:border-cyan-400/30'
                          }`}
                        >
                          <div className="text-xs font-semibold">{p.label}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{p.description}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label
                      htmlFor="response-mode-select"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Default response mode
                    </label>
                    <select
                      id="response-mode-select"
                      value={settings.chatResponseMode}
                      onChange={(e) =>
                        onUpdateSettings({
                          chatResponseMode: e.target.value as DiveshSettings['chatResponseMode'],
                        })
                      }
                      className="w-full rounded-lg bg-[#050B18] border border-cyan-400/20 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400/60"
                    >
                      {CHAT_RESPONSE_MODES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} — {m.description}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="language-select"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Language preference
                    </label>
                    <select
                      id="language-select"
                      value={settings.language}
                      onChange={(e) =>
                        onUpdateSettings({
                          language: e.target.value as DiveshSettings['language'],
                        })
                      }
                      className="w-full rounded-lg bg-[#050B18] border border-cyan-400/20 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400/60"
                    >
                      {LANGUAGE_OPTIONS.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="custom-ai-instructions"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Additional personal preferences (optional)
                  </label>
                  <textarea
                    id="custom-ai-instructions"
                    rows={4}
                    maxLength={1800}
                    value={settings.customInstruction}
                    onChange={(e) => onUpdateSettings({ customInstruction: e.target.value })}
                    placeholder="Add personal context, preferred tone, coding stack, or formatting preferences..."
                    className="w-full rounded-xl bg-[#050B18] border border-cyan-400/20 p-3 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60 resize-y"
                  />
                </div>
              </div>
            )}

            {/* TAB 3: APPEARANCE & MOTION */}
            {tab === 'appearance' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    Appearance, Motion & Gestures
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Tune HUD colors, holographic reactor physics, sound cues, and optional camera gestures.
                  </p>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-300">HUD Accent Theme</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {(
                      [
                        { id: 'cyan', label: 'JARVIS Cyan', swatch: '#22d3ee' },
                        { id: 'cobalt', label: 'Electric Cobalt', swatch: '#3b82f6' },
                        { id: 'emerald', label: 'Emerald Grid', swatch: '#34d399' },
                        { id: 'arctic', label: 'Arctic Silver', swatch: '#e2e8f0' },
                      ] as Array<{ id: HudTheme; label: string; swatch: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateSettings({ hudTheme: t.id })}
                        className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          settings.hudTheme === t.id
                            ? 'border-cyan-400/60 bg-cyan-500/12 text-white'
                            : 'border-cyan-400/15 bg-[#060E1F] text-slate-300'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: t.swatch }}
                        />
                        <span className="truncate">{t.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-300">
                    Animation intensity
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#050B18] border border-cyan-400/15">
                    {(['low', 'balanced', 'high'] as AnimationIntensity[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onUpdateSettings({ animationIntensity: lvl })}
                        className={`py-2 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                          settings.animationIntensity === lvl
                            ? 'bg-cyan-500/20 text-cyan-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-cyan-400/10 border-y border-cyan-400/15">
                  {(
                    [
                      ['particlesEnabled', 'Holographic orbiting particles', 'Animated micro-particles around the central AI reactor.'],
                      ['backgroundMotion', 'Mouse-following ambient light', 'Subtle electric-blue light field that follows your pointer on desktop.'],
                      ['soundVisualization', 'Sound-reactive wave visualization', 'Radial audio frequency bars reacting to live speech.'],
                      ['uiSounds', 'HUD interface sound effects', 'Subtle futuristic tones for activation, chimes, and reminders.'],
                      ['reducedMotion', 'Reduced-motion accessibility mode', 'Minimizes continuous animations across the dashboard.'],
                      ['gestureControl', 'Optional webcam wave gesture', 'Requires explicit camera permission. Wave hand to open Live Voice mode.'],
                    ] as const
                  ).map(([key, label, desc]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-4 py-3.5 cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-medium text-slate-100">{label}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(settings[key])}
                        onChange={(e) => onUpdateSettings({ [key]: e.target.checked })}
                        className="w-4 h-4 accent-cyan-400 shrink-0 cursor-pointer"
                      />
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReplayBoot();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-cyan-400/30 text-xs font-medium text-cyan-200 hover:bg-cyan-500/10 transition-colors cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Replay startup boot sequence</span>
                </button>
              </div>
            )}

            {/* TAB 4: MEMORY, ACCESSIBILITY & PRIVACY CENTER */}
            {tab === 'privacy' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    Memory, Accessibility & Privacy Center
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Control conversation context, readability, local data storage, and privacy preferences.
                  </p>
                </div>

                <div className="divide-y divide-cyan-400/10 border-y border-cyan-400/15">
                  <label className="flex items-center justify-between gap-4 py-3.5 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-slate-100">
                        Conversation memory
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Include previous turns in the active conversation so DIVESH AI understands follow-up questions.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.memoryEnabled}
                      onChange={(e) => onUpdateSettings({ memoryEnabled: e.target.checked })}
                      className="w-4 h-4 accent-cyan-400 shrink-0 cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-4 py-3.5 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-slate-100">High-contrast borders</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Strengthen panel borders and contrast for easier scanning.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.highContrast}
                      onChange={(e) => onUpdateSettings({ highContrast: e.target.checked })}
                      className="w-4 h-4 accent-cyan-400 shrink-0 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-slate-300">
                    Accessibility text size
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#050B18] border border-cyan-400/15">
                    {(['compact', 'standard', 'large'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => onUpdateSettings({ fontSize: sz })}
                        className={`py-2 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                          settings.fontSize === sz
                            ? 'bg-cyan-500/20 text-cyan-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Privacy Architecture Disclosure */}
                <div className="p-4 rounded-xl bg-[#060E1F] border border-cyan-400/15 space-y-2 text-xs text-slate-300 leading-relaxed">
                  <div className="font-semibold text-cyan-200">Privacy & Architecture Transparency</div>
                  <p>
                    Your chat history, notes, tasks, custom voice profiles, and settings are stored locally inside your browser (`localStorage`). API keys are kept strictly server-side and are never exposed to the browser.
                  </p>
                  <p className="text-slate-400">
                    When you send a prompt, upload a document/image, or start Live Voice, your request is transmitted securely to the DIVESH AI server and processed by Google Gemini models. Optional microphone and webcam features activate only with your explicit permission.
                  </p>
                </div>

                {/* Data Management & Restore Defaults */}
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onClearAllConversations}
                    className="px-3.5 py-2 rounded-lg border border-red-400/30 bg-red-500/10 text-xs font-medium text-red-200 hover:bg-red-500/20 transition-colors cursor-pointer"
                  >
                    Clear chat history
                  </button>
                  <button
                    type="button"
                    onClick={onClearCustomVoices}
                    className="px-3.5 py-2 rounded-lg border border-red-400/30 bg-red-500/10 text-xs font-medium text-red-200 hover:bg-red-500/20 transition-colors cursor-pointer"
                  >
                    Clear custom voices
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreDefaults();
                      onUpdateSettings(DEFAULT_SETTINGS);
                    }}
                    className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-400/30 text-xs font-medium text-cyan-200 hover:bg-cyan-500/10 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore defaults</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
