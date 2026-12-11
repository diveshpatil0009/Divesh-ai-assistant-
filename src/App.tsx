import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckSquare,
  Code2,
  Copy,
  CornerDownLeft,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Hand,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Paperclip,
  Pause,
  PhoneOff,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Settings,
  Square,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AiReactor } from './components/AiReactor';
import { BootSequence } from './components/BootSequence';
import { DiveshLogo } from './components/DiveshLogo';
import { GestureController } from './components/GestureController';
import { MarkdownRenderer } from './components/MarkdownRenderer';
import { ProductivityHub } from './components/ProductivityHub';
import { SettingsModal } from './components/SettingsModal';
import { TranscriptPanel } from './components/TranscriptPanel';
import { useSpeechControls } from './hooks/useSpeechControls';
import { useVoiceSession } from './hooks/useVoiceSession';
import {
  CHAT_RESPONSE_MODES,
  DEFAULT_SETTINGS,
  VOICE_OPTIONS,
} from './types/voice';
import type {
  AttachmentFile,
  ChatMessage,
  Conversation,
  CustomVoice,
  DiveshSettings,
  ProductivityNote,
  ProductivityTask,
  ReactorState,
  VoiceName,
  WebSource,
} from './types/voice';
import {
  exportConversationAsPdf,
  exportConversationAsTxt,
  playHudTone,
} from './utils/export';
import { formatClockTimestamp, formatDuration } from './utils/pcm';

type WorkspaceView = 'chat' | 'live' | 'productivity' | 'favorites';

interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'error';
}

const STORAGE_KEYS = {
  settings: 'divesh-ai-settings-v1',
  conversations: 'divesh-ai-conversations-v1',
  customVoices: 'cadence-custom-voices', // Preserve existing saved custom voices
  notes: 'divesh-ai-notes-v1',
  tasks: 'divesh-ai-tasks-v1',
  bootedSession: 'divesh-ai-booted-session',
};

const WELCOME_PROMPTS = [
  {
    label: 'Identity',
    text: 'Introduce yourself and tell me what DIVESH AI can do.',
    web: false,
    dev: false,
  },
  {
    label: 'Web Research',
    text: 'Search the latest major breakthroughs in AI and summarize with sources.',
    web: true,
    dev: false,
  },
  {
    label: 'Developer Mode',
    text: 'Write a clean, reusable TypeScript debounce hook with an example and explanation.',
    web: false,
    dev: true,
  },
  {
    label: 'Hinglish',
    text: 'Mujhe machine learning aur deep learning ka difference simple Hinglish mein samjhao.',
    web: false,
    dev: false,
  },
];

function safeLoadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getTimeGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function createEmptyConversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'New Session',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export default function App() {
  const [showBoot, setShowBoot] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem(STORAGE_KEYS.bootedSession) !== '1';
  });

  const [settings, setSettings] = useState<DiveshSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...safeLoadJson<Partial<DiveshSettings>>(STORAGE_KEYS.settings, {}),
  }));

  const [customVoices, setCustomVoices] = useState<CustomVoice[]>(() =>
    safeLoadJson<CustomVoice[]>(STORAGE_KEYS.customVoices, []),
  );

  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const saved = safeLoadJson<Conversation[]>(STORAGE_KEYS.conversations, []);
    return saved.length > 0 ? saved : [createEmptyConversation()];
  });
  const [activeConvId, setActiveConvId] = useState<string>(() => conversations[0]?.id ?? '');

  const [notes, setNotes] = useState<ProductivityNote[]>(() =>
    safeLoadJson<ProductivityNote[]>(STORAGE_KEYS.notes, []),
  );
  const [tasks, setTasks] = useState<ProductivityTask[]>(() =>
    safeLoadJson<ProductivityTask[]>(STORAGE_KEYS.tasks, []),
  );

  const [view, setView] = useState<WorkspaceView>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    'voice' | 'intelligence' | 'appearance' | 'privacy'
  >('voice');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [composerText, setComposerText] = useState('');
  const [attachments, setAttachments] = useState<AttachmentFile[]>([]);
  const [webResearch, setWebResearch] = useState(false);
  const [developerMode, setDeveloperMode] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [followUpVoiceText, setFollowUpVoiceText] = useState('');

  const [nowClock, setNowClock] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pointerPos, setPointerPos] = useState({ x: 50, y: 25 });

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const dictationBaseRef = useRef<string>('');

  const notify = useCallback(
    (message: string, tone: 'info' | 'error' = 'info') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      if (settings.uiSounds) {
        playHudTone(tone === 'error' ? 'error' : 'notify');
      }
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    [settings.uiSounds],
  );

  // Persist local state
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.customVoices, JSON.stringify(customVoices));
    } catch {
      // Ignore quota errors
    }
  }, [customVoices]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.conversations,
        JSON.stringify(conversations.slice(0, 40)),
      );
    } catch {
      // Ignore quota errors
    }
  }, [conversations]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
    } catch {
      // Ignore quota errors
    }
  }, [notes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(tasks));
    } catch {
      // Ignore quota errors
    }
  }, [tasks]);

  // Apply HUD theme & accessibility classes to document root
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-hud-theme', settings.hudTheme);
    root.classList.toggle('reduced-motion-mode', settings.reducedMotion);
    root.classList.toggle('high-contrast-mode', settings.highContrast);
  }, [settings.hudTheme, settings.reducedMotion, settings.highContrast]);

  // Live digital clock & reminder monitor
  useEffect(() => {
    const id = window.setInterval(() => {
      const current = new Date();
      setNowClock(current);

      const hhmm = `${String(current.getHours()).padStart(2, '0')}:${String(
        current.getMinutes(),
      ).padStart(2, '0')}`;
      setTasks((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (!t.completed && t.reminderTime === hhmm && !t.reminded) {
            changed = true;
            notify(`Reminder: ${t.title}`);
            return { ...t, reminded: true };
          }
          return t;
        });
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [notify]);

  // Fullscreen sync
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Mouse-following ambient light (desktop only, respects reduced motion)
  useEffect(() => {
    if (!settings.backgroundMotion || settings.reducedMotion) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const x = (e.clientX / window.innerWidth) * 100;
      const y = (e.clientY / window.innerHeight) * 100;
      setPointerPos({ x, y });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [settings.backgroundMotion, settings.reducedMotion]);

  // Global keyboard shortcuts (Ctrl/Cmd + K for search, Escape to close dialogs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSidebarOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if (e.key === 'Escape') {
        if (confirmClearOpen) setConfirmClearOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (sidebarOpen) setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmClearOpen, settingsOpen, sidebarOpen]);

  // Voice Studio Speech Controls (TTS + STT)
  const {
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
  } = useSpeechControls(settings, customVoices, notify);

  // Preserved Gemini Live Real-Time Voice Session
  const liveSession = useVoiceSession(settings.inputMode);

  const isLiveActive =
    liveSession.connectionState === 'listening' ||
    liveSession.connectionState === 'thinking' ||
    liveSession.connectionState === 'speaking';
  const isLiveConnecting = liveSession.connectionState === 'connecting';

  // Keep Live Voice output volume synced with Voice Studio volume
  useEffect(() => {
    liveSession.setVolume(settings.volume);
  }, [settings.volume, liveSession.setVolume]);

  const resolveActiveVoice = useCallback(() => {
    const custom = customVoices.find((v) => v.id === settings.selectedVoiceId);
    if (custom) {
      return {
        displayName: custom.name,
        baseVoice: custom.baseVoice,
        voiceDirection: custom.vocalDirection,
      };
    }
    const builtin = VOICE_OPTIONS.find((v) => v.name === settings.selectedVoiceId);
    return {
      displayName: builtin?.name ?? 'Charon',
      baseVoice: (builtin?.name ?? 'Charon') as VoiceName,
      voiceDirection: undefined,
    };
  }, [customVoices, settings.selectedVoiceId]);

  const activeVoiceInfo = useMemo(() => resolveActiveVoice(), [resolveActiveVoice]);

  const startLiveVoice = useCallback(
    (initialPrompt?: string) => {
      stopSpeaking();
      const resolved = resolveActiveVoice();
      if (settings.uiSounds) playHudTone('ready');
      void liveSession.connect({
        voiceName: resolved.baseVoice,
        voiceDirection: resolved.voiceDirection,
        mode: settings.liveReasoningMode,
        personality: developerMode ? 'developer' : settings.personality,
        responseMode: settings.chatResponseMode,
        language: settings.language,
        systemInstruction: settings.customInstruction,
        initialPrompt,
      });
    },
    [
      developerMode,
      liveSession,
      resolveActiveVoice,
      settings.chatResponseMode,
      settings.customInstruction,
      settings.language,
      settings.liveReasoningMode,
      settings.personality,
      settings.uiSounds,
      stopSpeaking,
    ],
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? conversations[0] ?? null,
    [activeConvId, conversations],
  );

  // Auto-scroll chat stream smoothly when messages update
  useEffect(() => {
    if (view === 'chat') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeConversation?.messages, view]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [conversations, searchQuery]);

  const favoriteMessages = useMemo(() => {
    const list: Array<{ convId: string; convTitle: string; message: ChatMessage }> = [];
    for (const c of conversations) {
      for (const m of c.messages) {
        if (m.favorite) {
          list.push({ convId: c.id, convTitle: c.title, message: m });
        }
      }
    }
    return list;
  }, [conversations]);

  // Unified AI Reactor state across Live Voice, Chat Streaming, TTS, and Attachments
  const reactorState: ReactorState = useMemo(() => {
    if (liveSession.connectionState === 'error' || chatError) return 'error';
    if (liveSession.connectionState === 'speaking' || speakingMessageId) return 'speaking';
    if (liveSession.connectionState === 'listening' || isDictating) return 'listening';
    if (liveSession.connectionState === 'connecting') return 'connecting';
    if (liveSession.connectionState === 'thinking' || isSpeechLoading) return 'thinking';
    if (isGenerating) {
      return webResearch || attachments.length > 0 ? 'processing' : 'thinking';
    }
    return 'idle';
  }, [
    attachments.length,
    chatError,
    isDictating,
    isGenerating,
    isSpeechLoading,
    liveSession.connectionState,
    speakingMessageId,
    webResearch,
  ]);

  const updateSettings = useCallback((patch: Partial<DiveshSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleNewConversation = useCallback(() => {
    const fresh = createEmptyConversation();
    setConversations((prev) => [fresh, ...prev]);
    setActiveConvId(fresh.id);
    setView('chat');
    setChatError(null);
    setSidebarOpen(false);
    if (settings.uiSounds) playHudTone('click');
  }, [settings.uiSounds]);

  const handleDeleteConversation = (id: string) => {
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyConversation();
        setActiveConvId(fresh.id);
        return [fresh];
      }
      if (activeConvId === id) {
        setActiveConvId(remaining[0].id);
      }
      return remaining;
    });
    notify('Conversation removed.');
  };

  const handleConfirmClearChat = () => {
    if (!activeConversation) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, title: 'New Session', messages: [], updatedAt: new Date().toISOString() }
          : c,
      ),
    );
    setConfirmClearOpen(false);
    notify('Active conversation cleared.');
  };

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const next: AttachmentFile[] = [];
    for (const file of files.slice(0, 4 - attachments.length)) {
      if (file.size > 10 * 1024 * 1024) {
        notify(`${file.name} exceeds the 10 MB upload limit.`, 'error');
        continue;
      }
      try {
        const base64 = await readFileAsBase64(file);
        const isImg = file.type.startsWith('image/');
        next.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          base64,
          previewUrl: isImg ? `data:${file.type};base64,${base64}` : undefined,
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : 'File upload error.', 'error');
      }
    }

    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next].slice(0, 4));
      notify(`Attached ${next.length} ${next.length === 1 ? 'file' : 'files'}.`);
    }
  };

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
  }, []);

  const sendChatMessage = useCallback(
    async (
      overrideText?: string,
      opts?: { web?: boolean; dev?: boolean; regenerateTargetId?: string },
    ) => {
      const promptText = (overrideText ?? composerText).trim();
      const filesToSend = overrideText ? [] : attachments;
      if (!promptText && filesToSend.length === 0) return;
      if (isGenerating) return;

      const conv = activeConversation ?? createEmptyConversation();
      if (!activeConversation) {
        setConversations([conv]);
        setActiveConvId(conv.id);
      }

      setChatError(null);
      setView('chat');
      const useWeb = opts?.web ?? webResearch;
      const useDev = opts?.dev ?? developerMode;
      if (opts?.web !== undefined) setWebResearch(opts.web);
      if (opts?.dev !== undefined) setDeveloperMode(opts.dev);

      if (!overrideText) {
        setComposerText('');
        setAttachments([]);
      }

      const timestamp = formatClockTimestamp();
      const userMsgId = `msg-u-${Date.now()}`;
      const assistantMsgId = `msg-a-${Date.now() + 1}`;

      // Build history to send to backend
      let baseMessages = conv.messages;
      if (opts?.regenerateTargetId) {
        const idx = baseMessages.findIndex((m) => m.id === opts.regenerateTargetId);
        if (idx > 0) {
          baseMessages = baseMessages.slice(0, idx);
        }
      }

      const newUserMessage: ChatMessage | null = opts?.regenerateTargetId
        ? null
        : {
            id: userMsgId,
            role: 'user',
            content: promptText,
            timestamp,
            attachments: filesToSend.map((f) => ({
              id: f.id,
              name: f.name,
              mimeType: f.mimeType,
              size: f.size,
              previewUrl: f.previewUrl,
            })),
          };

      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        timestamp: formatClockTimestamp(),
        isStreaming: true,
        modeUsed: settings.chatResponseMode,
      };

      const updatedMessages = [
        ...baseMessages,
        ...(newUserMessage ? [newUserMessage] : []),
        placeholderAssistant,
      ];

      const nextTitle =
        conv.messages.length === 0 && promptText
          ? promptText.slice(0, 44) + (promptText.length > 44 ? '…' : '')
          : conv.title;

      setConversations((prev) =>
        prev.map((c) =>
          c.id === conv.id
            ? {
                ...c,
                title: nextTitle,
                updatedAt: new Date().toISOString(),
                messages: updatedMessages,
              }
            : c,
        ),
      );

      // Prepare API messages payload (attaching raw base64 for the current turn)
      const apiMessages = [
        ...baseMessages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        ...(newUserMessage
          ? [
              {
                role: 'user' as const,
                content: promptText,
                attachments: filesToSend.map((f) => ({
                  name: f.name,
                  mimeType: f.mimeType,
                  base64: f.base64,
                })),
              },
            ]
          : []),
      ];

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsGenerating(true);

      let accumulatedText = '';
      let collectedSources: WebSource[] = [];

      try {
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: apiMessages,
            responseMode: settings.chatResponseMode,
            personality: settings.personality,
            language: settings.language,
            customInstruction: settings.customInstruction,
            webResearch: useWeb,
            developerMode: useDev,
            memoryEnabled: settings.memoryEnabled,
          }),
        });

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Request failed (${res.status}).`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const line = rawEvent.trim();
            if (!line.startsWith('data:')) continue;
            const jsonText = line.slice(5).trim();
            if (!jsonText) continue;

            let parsed: {
              type: string;
              text?: string;
              sources?: WebSource[];
              message?: string;
            };
            try {
              parsed = JSON.parse(jsonText);
            } catch {
              continue;
            }

            if (parsed.type === 'chunk' && parsed.text) {
              accumulatedText += parsed.text;
              const snapshot = accumulatedText;
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === conv.id
                    ? {
                        ...c,
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId ? { ...m, content: snapshot } : m,
                        ),
                      }
                    : c,
                ),
              );
            } else if (parsed.type === 'sources' && Array.isArray(parsed.sources)) {
              collectedSources = parsed.sources;
              const srcSnapshot = collectedSources;
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === conv.id
                    ? {
                        ...c,
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId ? { ...m, sources: srcSnapshot } : m,
                        ),
                      }
                    : c,
                ),
              );
            } else if (parsed.type === 'error') {
              throw new Error(parsed.message || 'Streaming interrupted.');
            }
          }
        }

        // Finalize assistant message
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conv.id
              ? {
                  ...c,
                  updatedAt: new Date().toISOString(),
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content: accumulatedText || 'No response received. Please try again.',
                          sources: collectedSources.length > 0 ? collectedSources : m.sources,
                          isStreaming: false,
                        }
                      : m,
                  ),
                }
              : c,
          ),
        );

        if (settings.autoSpeakReplies && accumulatedText.trim()) {
          void speakText(accumulatedText, assistantMsgId);
        }
      } catch (err) {
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        if (isAbort) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conv.id
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            content: accumulatedText || 'Generation stopped.',
                            isStreaming: false,
                          }
                        : m,
                    ),
                  }
                : c,
            ),
          );
          notify('Response generation stopped.');
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to reach DIVESH AI.';
          setChatError(msg);
          notify(msg, 'error');
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conv.id
                ? {
                    ...c,
                    messages: c.messages.filter((m) => m.id !== assistantMsgId),
                  }
                : c,
            ),
          );
        }
      } finally {
        abortControllerRef.current = null;
        setIsGenerating(false);
      }
    },
    [
      activeConversation,
      attachments,
      composerText,
      developerMode,
      isGenerating,
      notify,
      settings.autoSpeakReplies,
      settings.chatResponseMode,
      settings.customInstruction,
      settings.language,
      settings.memoryEnabled,
      settings.personality,
      speakText,
      webResearch,
    ],
  );

  const handleComposerKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendChatMessage();
    }
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      notify('Response copied to clipboard.');
      window.setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      notify('Clipboard unavailable.', 'error');
    }
  };

  const handleToggleFavorite = (convId: string, msgId: string) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === msgId ? { ...m, favorite: !m.favorite } : m,
              ),
            }
          : c,
      ),
    );
  };

  const handleFeedback = (convId: string, msgId: string, value: 'up' | 'down') => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === msgId ? { ...m, feedback: m.feedback === value ? null : value } : m,
              ),
            }
          : c,
      ),
    );
    notify(value === 'up' ? 'Marked response helpful.' : 'Feedback noted.');
  };

  const handleRegenerate = (assistantMsgId: string) => {
    if (!activeConversation || isGenerating) return;
    const idx = activeConversation.messages.findIndex((m) => m.id === assistantMsgId);
    if (idx <= 0) return;
    const prevUserMsg = [...activeConversation.messages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === 'user');
    if (!prevUserMsg) return;
    void sendChatMessage(prevUserMsg.content, { regenerateTargetId: assistantMsgId });
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      notify('Fullscreen mode is restricted in this view.', 'error');
    }
  };

  const handleVoiceFollowUpSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!followUpVoiceText.trim()) return;
    if (liveSession.sendTextMessage(followUpVoiceText)) {
      setFollowUpVoiceText('');
    }
  };

  const handleBootFinish = useCallback(() => {
    window.sessionStorage.setItem(STORAGE_KEYS.bootedSession, '1');
    setShowBoot(false);
  }, []);

  const fontSizeClass =
    settings.fontSize === 'compact'
      ? 'text-[13.5px]'
      : settings.fontSize === 'large'
        ? 'text-[16px]'
        : 'text-[14.5px]';

  const statusLabelMap: Record<ReactorState, string> = {
    idle: 'IDLE',
    connecting: 'INITIALIZING',
    listening: 'LISTENING',
    thinking: 'THINKING',
    speaking: 'SPEAKING',
    processing: 'PROCESSING',
    error: 'WARNING',
  };

  const liveStageHeadline = (() => {
    if (liveSession.connectionState === 'connecting') return 'Establishing neural voice link';
    if (liveSession.connectionState === 'error') return 'Voice link interrupted';
    if (liveSession.connectionState === 'speaking') return `${activeVoiceInfo.displayName} is speaking`;
    if (liveSession.connectionState === 'thinking') return 'Processing response';
    if (liveSession.connectionState === 'listening') {
      if (liveSession.isMuted) return 'Microphone muted';
      if (settings.inputMode === 'push-to-talk') {
        return liveSession.isPttActive ? 'Transmitting voice' : 'Hold button to speak';
      }
      return 'Listening in real time';
    }
    return 'DIVESH AI Live Voice Core';
  })();

  return (
    <div className="relative h-screen flex flex-col bg-[#03060C] text-slate-100 hud-grid-bg overflow-hidden">
      {/* Mouse-following electric-blue ambient glow */}
      {settings.backgroundMotion && !settings.reducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-300"
          style={{
            background: `radial-gradient(560px circle at ${pointerPos.x}% ${pointerPos.y}%, var(--hud-glow), transparent 68%)`,
          }}
        />
      )}

      {/* Cinematic Startup Sequence (once per session, skippable) */}
      {showBoot && (
        <BootSequence
          hudTheme={settings.hudTheme}
          reducedMotion={settings.reducedMotion}
          uiSounds={settings.uiSounds}
          onComplete={handleBootFinish}
        />
      )}

      {/* Optional Webcam Gesture Controller */}
      <GestureController
        enabled={settings.gestureControl}
        onWaveDetected={() => {
          setView('live');
          if (!isLiveActive && !isLiveConnecting) {
            startLiveVoice();
          }
          notify('Wave gesture detected — Live Voice activated.');
        }}
        onDisable={() => updateSettings({ gestureControl: false })}
        onError={(msg) => notify(msg, 'error')}
      />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 right-4 z-50 flex flex-col gap-2 max-w-xs w-full pointer-events-none"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto hud-glass px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 shadow-xl ${
                t.tone === 'error'
                  ? 'border-red-400/40 text-red-200'
                  : 'border-cyan-400/35 text-cyan-100'
              }`}
            >
              <AlertCircle
                className={`w-3.5 h-3.5 shrink-0 ${
                  t.tone === 'error' ? 'text-red-400' : 'text-cyan-400'
                }`}
              />
              <span className="leading-snug">{t.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Clear Chat Confirmation Modal */}
      {confirmClearOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm clear chat"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
        >
          <div className="hud-glass max-w-sm w-full rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">
              Clear active conversation?
            </h2>
            <p className="text-xs leading-relaxed text-slate-400">
              All messages in “{activeConversation?.title || 'this chat'}” will be permanently removed from local history.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-cyan-400/20 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmClearChat}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white cursor-pointer"
              >
                Clear chat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings & Voice Studio Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        customVoices={customVoices}
        browserVoices={browserVoices}
        isSpeaking={Boolean(speakingMessageId)}
        isSpeechPaused={isSpeechPaused}
        onPauseSpeech={pauseSpeaking}
        onResumeSpeech={resumeSpeaking}
        onStopSpeech={stopSpeaking}
        onUpdateSettings={updateSettings}
        onSaveCustomVoice={(voice) => {
          setCustomVoices((prev) => [voice, ...prev]);
          updateSettings({ speechEngine: 'gemini', selectedVoiceId: voice.id });
        }}
        onDeleteCustomVoice={(id) => {
          setCustomVoices((prev) => prev.filter((v) => v.id !== id));
          if (settings.selectedVoiceId === id) {
            updateSettings({ selectedVoiceId: 'Charon' });
          }
          notify('Custom voice removed.');
        }}
        onReplayBoot={() => setShowBoot(true)}
        onClearAllConversations={() => {
          const fresh = createEmptyConversation();
          setConversations([fresh]);
          setActiveConvId(fresh.id);
          notify('All local chat history cleared.');
        }}
        onClearCustomVoices={() => {
          setCustomVoices([]);
          updateSettings({ selectedVoiceId: 'Charon' });
          notify('Custom voices cleared.');
        }}
        onRestoreDefaults={() => {
          setSettings(DEFAULT_SETTINGS);
          notify('Default DIVESH AI preferences restored.');
        }}
        onNotify={notify}
        onClose={() => setSettingsOpen(false)}
      />

      {/* TOP HUD HEADER */}
      <header className="relative z-20 h-14 shrink-0 flex items-center justify-between gap-4 px-4 sm:px-6 border-b border-cyan-400/15 bg-[#050B17]/90 backdrop-blur-xl">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((p) => !p)}
            aria-label="Toggle navigation sidebar"
            className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <DiveshLogo size="sm" showText={true} />
        </div>

        {/* Center Live Status & Time-Based Greeting */}
        <div className="hidden md:flex items-center gap-4 text-xs">
          <span className="text-slate-300">
            {getTimeGreeting(nowClock)} — <span className="text-cyan-300 font-medium">DIVESH AI ONLINE</span>
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="font-mono text-[11px] tracking-widest text-cyan-200 tabular-nums">
            STATE: {statusLabelMap[reactorState]}
          </span>
        </div>

        {/* Right Live Clock & HUD Controls */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="hidden sm:flex flex-col items-end leading-tight mr-1">
            <span className="font-mono text-xs font-medium tabular-nums text-cyan-200">
              {nowClock.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false,
              })}
            </span>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {nowClock.toLocaleDateString([], {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>

          <button
            type="button"
            onClick={() => updateSettings({ uiSounds: !settings.uiSounds })}
            aria-label={settings.uiSounds ? 'Mute interface sounds' : 'Enable interface sounds'}
            title={settings.uiSounds ? 'Sound on' : 'Sound muted'}
            className="p-2 rounded-lg border border-cyan-400/15 bg-[#081226] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/35 transition-colors cursor-pointer"
          >
            {settings.uiSounds ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="hidden sm:inline-flex p-2 rounded-lg border border-cyan-400/15 bg-[#081226] text-slate-300 hover:text-cyan-200 hover:border-cyan-400/35 transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsTab('voice');
              setSettingsOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/25 bg-cyan-500/10 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </header>

      {/* BODY: SIDEBAR + MAIN STAGE */}
      <div className="relative z-10 flex-1 min-h-0 flex">
        {/* Mobile Sidebar Backdrop */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/65 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* LEFT SIDEBAR */}
        <aside
          aria-label="Conversations and modules"
          className={`fixed lg:static inset-y-0 left-0 z-30 w-72 shrink-0 flex flex-col border-r border-cyan-400/15 bg-[#050C1A]/95 lg:bg-[#050C1A]/80 backdrop-blur-xl transition-transform duration-200 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="p-4 space-y-3 border-b border-cyan-400/15">
            <button
              type="button"
              onClick={handleNewConversation}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-[#030712] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New conversation</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chats (Ctrl+K)"
                aria-label="Search conversations"
                className="w-full pl-8 pr-7 py-2 rounded-lg bg-[#040915] border border-cyan-400/15 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Primary Module Navigation */}
          <nav className="p-3 space-y-1 border-b border-cyan-400/15">
            {(
              [
                { id: 'chat', label: 'AI Assistant Chat', icon: MessageSquare },
                { id: 'live', label: 'Live Voice Core', icon: Radio },
                { id: 'productivity', label: 'Productivity Hub', icon: CheckSquare },
                {
                  id: 'favorites',
                  label: `Favorites (${favoriteMessages.length})`,
                  icon: Star,
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Recent Conversations */}
          <div className="flex-1 min-h-0 flex flex-col p-3">
            <div className="px-2 pb-2 text-[11px] font-medium text-slate-500">
              Recent conversations
            </div>
            <div className="flex-1 overflow-y-auto cadence-scroll space-y-1">
              {filteredConversations.length === 0 ? (
                <p className="px-2 py-4 text-xs text-slate-500">No matching chats.</p>
              ) : (
                filteredConversations.map((conv) => {
                  const active = view === 'chat' && conv.id === activeConversation?.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 transition-colors ${
                        active
                          ? 'bg-cyan-500/12 text-white border border-cyan-400/25'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveConvId(conv.id);
                          setView('chat');
                          setSidebarOpen(false);
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="text-xs font-medium truncate">{conv.title}</div>
                        <div className="text-[10px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {conv.messages.length} msgs
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteConversation(conv.id)}
                        aria-label={`Delete conversation ${conv.title}`}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-500 hover:text-red-400 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Sidebar Voice Studio Quick Card & Creator Footer */}
          <div className="p-3.5 border-t border-cyan-400/15 space-y-2.5 bg-[#040915]/70">
            <button
              type="button"
              onClick={() => {
                setSettingsTab('voice');
                setSettingsOpen(true);
                setSidebarOpen(false);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-cyan-400/20 bg-[#081326] hover:border-cyan-400/40 text-xs transition-colors cursor-pointer"
            >
              <span className="text-slate-300 truncate">
                Voice: <strong className="text-cyan-200">{activeVoiceInfo.displayName}</strong>
              </span>
              <span className="text-[11px] text-cyan-400 whitespace-nowrap">Studio</span>
            </button>

            <div className="px-1 text-[11px] text-slate-400 leading-snug">
              <div className="font-semibold tracking-wider text-slate-200">DIVESH AI</div>
              <div>Designed & Developed by Divesh</div>
            </div>
          </div>
        </aside>

        {/* MAIN CONTENT AREA */}
        <main className="flex-1 min-w-0 flex flex-col min-h-0">
          {/* VIEW 1: ASSISTANT CHAT */}
          {view === 'chat' && (
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Compact Session Action Strip when messages exist */}
              {activeConversation && activeConversation.messages.length > 0 && (
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-8 py-2.5 border-b border-cyan-400/15 bg-[#050C1A]/65 backdrop-blur-md">
                  <div className="flex items-center gap-3 min-w-0">
                    <AiReactor
                      state={reactorState}
                      size="sm"
                      hudTheme={settings.hudTheme}
                      intensity={settings.animationIntensity}
                      particlesEnabled={settings.particlesEnabled}
                      soundVisualization={settings.soundVisualization}
                      reducedMotion={settings.reducedMotion}
                      onClick={() => {
                        setView('live');
                        if (!isLiveActive && !isLiveConnecting) startLiveVoice();
                      }}
                      ariaLabel="Switch to Live Voice"
                    />
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-white truncate">
                        {activeConversation.title}
                      </h2>
                      <p className="text-[11px] text-slate-400 truncate">
                        {statusLabelMap[reactorState]} · {settings.personality} ·{' '}
                        {settings.chatResponseMode}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        exportConversationAsTxt(activeConversation);
                        notify('Exported conversation as TXT.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-400/15 text-xs text-slate-300 hover:text-cyan-200 hover:border-cyan-400/35 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>TXT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        exportConversationAsPdf(activeConversation);
                        notify('Exported conversation as PDF.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-400/15 text-xs text-slate-300 hover:text-cyan-200 hover:border-cyan-400/35 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-400/15 text-xs text-slate-300 hover:text-red-300 hover:border-red-400/35 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Clear</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Chat Messages OR Welcome Hero Reactor */}
              <div className="flex-1 min-h-0 overflow-y-auto cadence-scroll px-4 sm:px-8 py-6">
                {!activeConversation || activeConversation.messages.length === 0 ? (
                  <div className="max-w-3xl mx-auto flex flex-col items-center justify-center min-h-full py-6 text-center">
                    <AiReactor
                      state={reactorState}
                      size="lg"
                      hudTheme={settings.hudTheme}
                      intensity={settings.animationIntensity}
                      particlesEnabled={settings.particlesEnabled}
                      soundVisualization={settings.soundVisualization}
                      reducedMotion={settings.reducedMotion}
                      onClick={() => {
                        setView('live');
                        if (!isLiveActive && !isLiveConnecting) startLiveVoice();
                      }}
                      ariaLabel="Tap DIVESH AI core to start Live Voice"
                    />

                    <div className="mt-4 space-y-1.5">
                      <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[0.08em] text-white">
                        HELLO, I&apos;M DIVESH AI.
                      </h1>
                      <p className="font-mono text-xs tracking-[0.22em] text-cyan-300">
                        CREATED BY DIVESH.
                      </p>
                      <p className="font-mono text-xs tracking-[0.18em] text-slate-400">
                        YOUR INTELLIGENT ASSISTANT IS NOW ONLINE.
                      </p>
                    </div>

                    <p className="mt-4 text-xs text-slate-400 max-w-lg leading-relaxed">
                      Ask complex questions in English, Hindi, or Hinglish, search live web sources, analyze PDFs, DOCX, or images, write code, or tap the reactor for real-time voice conversation.
                    </p>

                    {/* Suggested Welcome Prompts */}
                    <div className="mt-7 w-full grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
                      {WELCOME_PROMPTS.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() =>
                            void sendChatMessage(item.text, { web: item.web, dev: item.dev })
                          }
                          className="hud-surface hover:border-cyan-400/45 rounded-xl p-4 transition-all group cursor-pointer"
                        >
                          <div className="text-[11px] font-mono tracking-wider text-cyan-300">
                            {item.label}
                          </div>
                          <p className="mt-1.5 text-xs sm:text-sm text-slate-200 group-hover:text-white leading-relaxed">
                            {item.text}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className={`max-w-4xl mx-auto space-y-6 ${fontSizeClass}`}>
                    {activeConversation.messages.map((msg) => {
                      const isUser = msg.role === 'user';
                      const isThisSpeaking = speakingMessageId === msg.id;
                      return (
                        <article
                          key={msg.id}
                          className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`w-full ${
                              isUser
                                ? 'max-w-2xl rounded-2xl bg-[#0D1E3D]/90 border border-cyan-400/25 px-4 py-3.5'
                                : 'hud-surface rounded-2xl px-5 py-4'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3 mb-2">
                              <span
                                className={`text-xs font-semibold tracking-wider ${
                                  isUser ? 'text-slate-200' : 'text-cyan-300'
                                }`}
                              >
                                {isUser ? 'YOU' : 'DIVESH AI'}
                              </span>
                              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                                {msg.timestamp}
                              </span>
                            </div>

                            {/* Attached Images / Docs */}
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="mb-3 flex flex-wrap gap-2">
                                {msg.attachments.map((att) =>
                                  att.previewUrl ? (
                                    <img
                                      key={att.id}
                                      src={att.previewUrl}
                                      alt={att.name}
                                      className="w-28 h-24 object-cover rounded-lg border border-cyan-400/25"
                                    />
                                  ) : (
                                    <div
                                      key={att.id}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#050C1B] border border-cyan-400/20 text-xs text-cyan-200"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      <span className="truncate max-w-[180px]">{att.name}</span>
                                    </div>
                                  ),
                                )}
                              </div>
                            )}

                            {isUser ? (
                              <p className="text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                                {msg.content}
                              </p>
                            ) : (
                              <MarkdownRenderer
                                content={msg.content}
                                isStreaming={msg.isStreaming}
                              />
                            )}

                            {/* Web Research Grounding Sources */}
                            {msg.sources && msg.sources.length > 0 && (
                              <div className="mt-4 pt-3 border-t border-cyan-400/15 space-y-2">
                                <div className="text-[11px] font-mono tracking-wider text-cyan-300">
                                  WEB SOURCES
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {msg.sources.map((src) => (
                                    <a
                                      key={src.uri}
                                      href={src.uri}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#050C1B] border border-cyan-400/20 hover:border-cyan-400/50 text-xs text-cyan-200 hover:text-white transition-colors max-w-xs"
                                    >
                                      <ExternalLink className="w-3 h-3 shrink-0" />
                                      <span className="truncate">{src.title}</span>
                                    </a>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Assistant Message Action Bar */}
                            {!isUser && !msg.isStreaming && (
                              <div className="mt-3.5 pt-2.5 border-t border-cyan-400/10 flex flex-wrap items-center gap-1 text-xs text-slate-400">
                                {isThisSpeaking ? (
                                  <>
                                    {isSpeechPaused ? (
                                      <button
                                        type="button"
                                        onClick={resumeSpeaking}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 text-cyan-300 cursor-pointer"
                                      >
                                        <Play className="w-3.5 h-3.5" />
                                        <span>Resume</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={pauseSpeaking}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 text-cyan-300 cursor-pointer"
                                      >
                                        <Pause className="w-3.5 h-3.5" />
                                        <span>Pause</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={stopSpeaking}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 text-red-300 cursor-pointer"
                                    >
                                      <Square className="w-3 h-3 fill-current" />
                                      <span>Stop</span>
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void speakText(msg.content, msg.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 hover:text-cyan-200 transition-colors cursor-pointer"
                                  >
                                    {isSpeechLoading && speakingMessageId === msg.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Volume2 className="w-3.5 h-3.5" />
                                    )}
                                    <span>Speak</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(msg)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 hover:text-cyan-200 transition-colors cursor-pointer"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleRegenerate(msg.id)}
                                  disabled={isGenerating}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 hover:text-cyan-200 transition-colors disabled:opacity-40 cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Regenerate</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleToggleFavorite(activeConversation.id, msg.id)}
                                  aria-label="Favorite response"
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 transition-colors cursor-pointer ${
                                    msg.favorite ? 'text-amber-300' : 'hover:text-amber-200'
                                  }`}
                                >
                                  <Star
                                    className={`w-3.5 h-3.5 ${msg.favorite ? 'fill-current' : ''}`}
                                  />
                                  <span>{msg.favorite ? 'Saved' : 'Favorite'}</span>
                                </button>

                                <div className="ml-auto flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleFeedback(activeConversation.id, msg.id, 'up')
                                    }
                                    aria-label="Helpful response"
                                    className={`p-1.5 rounded hover:bg-white/5 cursor-pointer ${
                                      msg.feedback === 'up' ? 'text-emerald-400' : ''
                                    }`}
                                  >
                                    <ThumbsUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleFeedback(activeConversation.id, msg.id, 'down')
                                    }
                                    aria-label="Not helpful"
                                    className={`p-1.5 rounded hover:bg-white/5 cursor-pointer ${
                                      msg.feedback === 'down' ? 'text-red-400' : ''
                                    }`}
                                  >
                                    <ThumbsDown className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                    <div ref={chatBottomRef} />
                  </div>
                )}
              </div>

              {/* COMPOSER DOCK */}
              <div className="shrink-0 px-4 sm:px-8 pt-3 pb-3 border-t border-cyan-400/15 bg-[#040915]/90 backdrop-blur-xl">
                <div className="max-w-4xl mx-auto space-y-2.5">
                  {/* Inline Error Banner */}
                  {chatError && (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg border border-red-400/35 bg-red-950/35 text-xs text-red-200"
                    >
                      <span>{chatError}</span>
                      <button
                        type="button"
                        onClick={() => setChatError(null)}
                        className="text-red-300 hover:text-white cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {/* Attachment Preview Chips */}
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {attachments.map((file) => (
                        <div
                          key={file.id}
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#08152C] border border-cyan-400/25 text-xs text-cyan-100"
                        >
                          {file.previewUrl ? (
                            <ImageIcon className="w-3.5 h-3.5 text-cyan-300" />
                          ) : (
                            <FileText className="w-3.5 h-3.5 text-cyan-300" />
                          )}
                          <span className="truncate max-w-[160px]">{file.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) => prev.filter((a) => a.id !== file.id))
                            }
                            aria-label={`Remove ${file.name}`}
                            className="text-slate-400 hover:text-red-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Module Toggles Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setWebResearch((p) => !p)}
                        aria-pressed={webResearch}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          webResearch
                            ? 'border-cyan-400/55 bg-cyan-500/20 text-cyan-100'
                            : 'border-cyan-400/15 bg-[#081226] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Web Research</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeveloperMode((p) => !p)}
                        aria-pressed={developerMode}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          developerMode
                            ? 'border-cyan-400/55 bg-cyan-500/20 text-cyan-100'
                            : 'border-cyan-400/15 bg-[#081226] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>Developer Mode</span>
                      </button>

                      <select
                        aria-label="Response depth mode"
                        value={settings.chatResponseMode}
                        onChange={(e) =>
                          updateSettings({
                            chatResponseMode: e.target.value as DiveshSettings['chatResponseMode'],
                          })
                        }
                        className="rounded-lg border border-cyan-400/15 bg-[#081226] px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-cyan-400/50 cursor-pointer"
                      >
                        {CHAT_RESPONSE_MODES.map((m) => (
                          <option key={m.id} value={m.id}>
                            Mode: {m.shortLabel}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setView('live');
                        if (!isLiveActive && !isLiveConnecting) startLiveVoice();
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Open Live Voice</span>
                    </button>
                  </div>

                  {/* Input Box */}
                  <div className="flex items-end gap-2 rounded-2xl border border-cyan-400/25 bg-[#071124] px-3 py-2 focus-within:border-cyan-400/60 transition-colors">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/*,.pdf,.docx,.txt,.md,.csv,.json,.js,.ts,.tsx,.py,.html,.css,.sql"
                      onChange={(e) => void handleFilePick(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach image, PDF, DOCX, or TXT"
                      aria-label="Attach image or document"
                      className="p-2 rounded-lg text-slate-400 hover:text-cyan-200 hover:bg-white/5 transition-colors shrink-0 cursor-pointer"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        dictationBaseRef.current = composerText;
                        toggleDictation((spoken, isFinal) => {
                          const base = dictationBaseRef.current;
                          const joined = base ? `${base} ${spoken}` : spoken;
                          setComposerText(joined);
                          if (isFinal) {
                            dictationBaseRef.current = joined;
                          }
                        });
                      }}
                      title={isDictating ? 'Stop voice dictation' : 'Voice dictation (Speech-to-Text)'}
                      aria-label={isDictating ? 'Stop voice dictation' : 'Start voice dictation'}
                      className={`p-2 rounded-lg transition-colors shrink-0 cursor-pointer ${
                        isDictating
                          ? 'bg-red-500/20 text-red-300 border border-red-400/40'
                          : 'text-slate-400 hover:text-cyan-200 hover:bg-white/5'
                      }`}
                    >
                      {isDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>

                    <textarea
                      rows={1}
                      value={composerText}
                      onChange={(e) => setComposerText(e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      placeholder={
                        isDictating
                          ? 'Listening for voice dictation…'
                          : 'Ask DIVESH AI anything… (Enter to send, Shift+Enter for new line)'
                      }
                      aria-label="Message DIVESH AI"
                      className="flex-1 min-w-0 max-h-36 bg-transparent py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none cadence-scroll"
                    />

                    {isGenerating ? (
                      <button
                        type="button"
                        onClick={stopGeneration}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void sendChatMessage()}
                        disabled={!composerText.trim() && attachments.length === 0}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-[#030712] text-xs font-semibold transition-colors disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>Send</span>
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* VIEW 2: FULL-STAGE LIVE VOICE CORE (Preserves & upgrades Gemini Live API!) */}
          {view === 'live' && (
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
              <section className="flex-1 min-w-0 flex flex-col justify-between px-5 sm:px-10 py-6">
                <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-cyan-200">LIVE VOICE CORE</span>
                    <span aria-hidden="true">·</span>
                    <span>Voice: {activeVoiceInfo.displayName}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {settings.liveReasoningMode === 'fast' ? 'Low-latency' : 'Deep reasoning'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsTab('voice');
                        setSettingsOpen(true);
                      }}
                      className="text-cyan-300 hover:underline cursor-pointer"
                    >
                      Change / Add voice
                    </button>
                  </div>
                  <span className="font-mono tabular-nums text-cyan-200">
                    {formatDuration(liveSession.elapsedSeconds)}
                  </span>
                </div>

                <div className="my-auto py-4 flex flex-col items-center text-center max-w-xl mx-auto">
                  <AiReactor
                    state={reactorState}
                    size="lg"
                    hudTheme={settings.hudTheme}
                    intensity={settings.animationIntensity}
                    particlesEnabled={settings.particlesEnabled}
                    soundVisualization={settings.soundVisualization}
                    reducedMotion={settings.reducedMotion}
                    isMuted={liveSession.isMuted}
                    inputAnalyserRef={liveSession.inputAnalyserRef}
                    outputAnalyserRef={liveSession.outputAnalyserRef}
                    onClick={() => {
                      if (!isLiveActive && !isLiveConnecting) {
                        startLiveVoice();
                      }
                    }}
                    ariaLabel="Activate DIVESH AI Live Voice"
                  />

                  <h1 className="mt-4 font-display text-2xl sm:text-3xl font-semibold text-white">
                    {liveStageHeadline}
                  </h1>
                  <p className="mt-2 text-xs sm:text-sm text-slate-400 max-w-md leading-relaxed">
                    Full-duplex real-time voice powered by DIVESH AI. Speak naturally and interrupt seamlessly at any moment.
                  </p>

                  {liveSession.errorMessage && (
                    <div
                      role="alert"
                      className="mt-4 w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-red-400/35 bg-red-950/35 text-xs text-red-200 text-left"
                    >
                      <span>{liveSession.errorMessage}</span>
                      <button
                        type="button"
                        onClick={liveSession.dismissError}
                        className="text-red-300 hover:text-white shrink-0 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    {!isLiveActive && !isLiveConnecting ? (
                      <button
                        type="button"
                        onClick={() => startLiveVoice()}
                        className="inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-[#030712] text-sm font-semibold transition-colors cursor-pointer"
                      >
                        <Mic className="w-4 h-4" />
                        <span>Start Live Voice</span>
                      </button>
                    ) : isLiveConnecting ? (
                      <button
                        type="button"
                        onClick={liveSession.disconnect}
                        className="px-6 py-3 rounded-xl border border-cyan-400/30 bg-[#081326] text-sm font-medium text-slate-200 cursor-pointer"
                      >
                        Cancel connection
                      </button>
                    ) : (
                      <>
                        {settings.inputMode === 'hands-free' ? (
                          <button
                            type="button"
                            onClick={liveSession.toggleMute}
                            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
                              liveSession.isMuted
                                ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                                : 'border-cyan-400/25 bg-[#081326] text-slate-100 hover:border-cyan-400/50'
                            }`}
                          >
                            {liveSession.isMuted ? (
                              <MicOff className="w-4 h-4" />
                            ) : (
                              <Mic className="w-4 h-4" />
                            )}
                            <span>{liveSession.isMuted ? 'Unmute' : 'Mute'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onPointerDown={() => liveSession.setPttPressed(true)}
                            onPointerUp={() => liveSession.setPttPressed(false)}
                            onPointerLeave={() => liveSession.setPttPressed(false)}
                            className={`inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold select-none cursor-pointer ${
                              liveSession.isPttActive
                                ? 'bg-cyan-500 text-[#030712]'
                                : 'border border-cyan-400/30 bg-[#081326] text-white'
                            }`}
                          >
                            <Mic className="w-4 h-4" />
                            <span>{liveSession.isPttActive ? 'Transmitting…' : 'Hold to talk'}</span>
                          </button>
                        )}

                        {liveSession.connectionState === 'speaking' && (
                          <button
                            type="button"
                            onClick={liveSession.interrupt}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-cyan-400/25 bg-[#081326] text-sm text-slate-200 hover:border-cyan-400/50 cursor-pointer"
                          >
                            <Hand className="w-4 h-4" />
                            <span>Interrupt</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={liveSession.disconnect}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold transition-colors cursor-pointer"
                        >
                          <PhoneOff className="w-4 h-4" />
                          <span>End call</span>
                        </button>
                      </>
                    )}
                  </div>

                  {isLiveActive && (
                    <div className="mt-5 flex items-center gap-3 text-slate-400">
                      <button
                        type="button"
                        onClick={() => liveSession.setIsSpeakerMuted((p) => !p)}
                        aria-label="Toggle speaker mute"
                        className="p-1.5 rounded hover:text-white cursor-pointer"
                      >
                        {liveSession.isSpeakerMuted ? (
                          <VolumeX className="w-4 h-4" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={liveSession.isSpeakerMuted ? 0 : settings.volume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          updateSettings({ volume: v });
                          if (v > 0 && liveSession.isSpeakerMuted) {
                            liveSession.setIsSpeakerMuted(false);
                          }
                        }}
                        aria-label="Live voice speaker volume"
                        className="w-28 accent-cyan-400 cursor-pointer"
                      />
                      <span className="font-mono text-xs tabular-nums w-9">
                        {Math.round((liveSession.isSpeakerMuted ? 0 : settings.volume) * 100)}%
                      </span>
                    </div>
                  )}
                </div>

                {/* Live Voice Text Interjection */}
                <form
                  onSubmit={handleVoiceFollowUpSubmit}
                  className="max-w-xl w-full mx-auto flex items-center gap-2 pt-3 border-t border-cyan-400/15"
                >
                  <input
                    type="text"
                    disabled={!isLiveActive}
                    value={followUpVoiceText}
                    onChange={(e) => setFollowUpVoiceText(e.target.value)}
                    placeholder={
                      isLiveActive
                        ? 'Type a follow-up or paste text to discuss aloud…'
                        : 'Start Live Voice above to speak or send live prompts'
                    }
                    className="flex-1 bg-transparent py-1.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-45"
                  />
                  <button
                    type="submit"
                    disabled={!isLiveActive || !followUpVoiceText.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/35 text-xs font-medium text-cyan-200 disabled:opacity-35 cursor-pointer"
                  >
                    <span>Send</span>
                    <CornerDownLeft className="w-3.5 h-3.5" />
                  </button>
                </form>
              </section>

              {/* Live Captions Panel */}
              <div className="w-full lg:w-[380px] xl:w-[420px] shrink-0 border-t lg:border-t-0 lg:border-l border-cyan-400/15 bg-[#050C1A]/75 flex flex-col min-h-[260px] lg:min-h-0">
                <TranscriptPanel
                  entries={liveSession.transcript}
                  connectionState={liveSession.connectionState}
                  onClear={liveSession.clearTranscript}
                />
              </div>
            </div>
          )}

          {/* VIEW 3: PRODUCTIVITY HUB */}
          {view === 'productivity' && (
            <ProductivityHub
              notes={notes}
              tasks={tasks}
              activeConversation={activeConversation}
              onAddNote={(title, body) => {
                setNotes((prev) => [
                  {
                    id: `note-${Date.now()}`,
                    title,
                    body,
                    updatedAt: new Date().toISOString(),
                  },
                  ...prev,
                ]);
              }}
              onUpdateNote={(id, title, body) => {
                setNotes((prev) =>
                  prev.map((n) =>
                    n.id === id ? { ...n, title, body, updatedAt: new Date().toISOString() } : n,
                  ),
                );
              }}
              onDeleteNote={(id) => {
                setNotes((prev) => prev.filter((n) => n.id !== id));
              }}
              onAddTask={(task) => {
                setTasks((prev) => [
                  {
                    ...task,
                    id: `task-${Date.now()}`,
                    completed: false,
                    createdAt: new Date().toISOString(),
                  },
                  ...prev,
                ]);
              }}
              onToggleTask={(id) => {
                setTasks((prev) =>
                  prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
                );
              }}
              onDeleteTask={(id) => {
                setTasks((prev) => prev.filter((t) => t.id !== id));
              }}
              onAskAiWithPrompt={(prompt) => {
                void sendChatMessage(prompt);
              }}
              onNotify={notify}
            />
          )}

          {/* VIEW 4: FAVORITES */}
          {view === 'favorites' && (
            <div className="flex-1 min-h-0 overflow-y-auto cadence-scroll px-5 sm:px-8 py-6">
              <div className="max-w-4xl mx-auto space-y-5">
                <div className="border-b border-cyan-400/15 pb-4">
                  <h1 className="font-display text-xl sm:text-2xl font-semibold text-white">
                    Favorite Responses
                  </h1>
                  <p className="mt-1 text-xs text-slate-400">
                    Star any DIVESH AI answer to save it here for instant reference.
                  </p>
                </div>

                {favoriteMessages.length === 0 ? (
                  <div className="hud-surface rounded-xl p-10 text-center">
                    <Star className="w-7 h-7 mx-auto text-cyan-400/60 mb-2" />
                    <p className="text-sm font-medium text-slate-200">No saved favorites yet</p>
                    <p className="mt-1 text-xs text-slate-400">
                      Click Favorite under any DIVESH AI response to pin it here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {favoriteMessages.map(({ convId, convTitle, message }) => (
                      <div key={message.id} className="hud-surface rounded-xl p-5 space-y-3">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-cyan-300 font-medium truncate">{convTitle}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[11px] text-slate-500">
                              {message.timestamp}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleFavorite(convId, message.id)}
                              className="text-amber-300 hover:text-slate-400 cursor-pointer"
                              title="Remove from favorites"
                            >
                              <Star className="w-4 h-4 fill-current" />
                            </button>
                          </div>
                        </div>
                        <MarkdownRenderer content={message.content} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* OFFICIAL FOOTER */}
          <footer className="shrink-0 px-4 sm:px-6 py-2 border-t border-cyan-400/15 bg-[#030710]/95 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display font-semibold tracking-widest text-slate-200">
                DIVESH AI
              </span>
              <span aria-hidden="true">·</span>
              <span>Created & Developed by Divesh</span>
            </div>
            <span className="text-slate-500">
              Your Intelligence. Your Assistant. Your Future.
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
