export type VoiceName = 'Zephyr' | 'Puck' | 'Charon' | 'Kore' | 'Fenrir';

export type ResponseMode = 'fast' | 'thinking';

export type ChatResponseMode = 'quick' | 'normal' | 'detailed' | 'expert' | 'step-by-step';

export type AiPersonality =
  | 'professional'
  | 'friendly'
  | 'teacher'
  | 'researcher'
  | 'developer'
  | 'creative';

export type LanguageOption = 'auto' | 'en' | 'hi' | 'hinglish' | 'es' | 'fr' | 'de' | 'ja';

export type HudTheme = 'cyan' | 'cobalt' | 'emerald' | 'arctic';

export type AnimationIntensity = 'low' | 'balanced' | 'high';

export type InputMode = 'hands-free' | 'push-to-talk';

export type ReactorState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'processing'
  | 'error';

export type ConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export interface TranscriptEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  isFinal: boolean;
}

export interface VoiceOption {
  name: VoiceName;
  gender: 'Male' | 'Female';
  accent: string;
  character: string;
  tone: string;
  stylePrompt: string;
}

export interface CustomVoice {
  id: string;
  name: string;
  baseVoice: VoiceName;
  character: string;
  tone: string;
  stylePrompt: string;
  vocalDirection: string;
  source: 'recorded' | 'uploaded' | 'described';
  createdAt: string;
}

export interface AttachmentFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  base64: string;
  previewUrl?: string;
}

export interface WebSource {
  title: string;
  uri: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachments?: Array<{
    id: string;
    name: string;
    mimeType: string;
    size: number;
    previewUrl?: string;
  }>;
  sources?: WebSource[];
  favorite?: boolean;
  feedback?: 'up' | 'down' | null;
  isStreaming?: boolean;
  modeUsed?: ChatResponseMode;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ProductivityNote {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
}

export interface ProductivityTask {
  id: string;
  title: string;
  category: 'daily' | 'study' | 'work';
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
  reminderTime?: string;
  reminded?: boolean;
  createdAt: string;
}

export interface DiveshSettings {
  // Intelligence
  personality: AiPersonality;
  chatResponseMode: ChatResponseMode;
  language: LanguageOption;
  customInstruction: string;
  memoryEnabled: boolean;

  // Voice Studio
  speechEngine: 'gemini' | 'browser';
  selectedVoiceId: string;
  browserVoiceUri: string;
  liveReasoningMode: ResponseMode;
  inputMode: InputMode;
  speechSpeed: number;
  speechPitch: number;
  volume: number;
  autoSpeakReplies: boolean;

  // Appearance & Motion
  hudTheme: HudTheme;
  animationIntensity: AnimationIntensity;
  particlesEnabled: boolean;
  backgroundMotion: boolean;
  soundVisualization: boolean;
  reducedMotion: boolean;
  uiSounds: boolean;
  gestureControl: boolean;

  // Accessibility
  fontSize: 'compact' | 'standard' | 'large';
  highContrast: boolean;
}

export const DEFAULT_SETTINGS: DiveshSettings = {
  personality: 'professional',
  chatResponseMode: 'normal',
  language: 'auto',
  customInstruction: '',
  memoryEnabled: true,

  speechEngine: 'gemini',
  selectedVoiceId: 'Charon',
  browserVoiceUri: '',
  liveReasoningMode: 'fast',
  inputMode: 'hands-free',
  speechSpeed: 1.0,
  speechPitch: 1.0,
  volume: 0.92,
  autoSpeakReplies: false,

  hudTheme: 'cyan',
  animationIntensity: 'balanced',
  particlesEnabled: true,
  backgroundMotion: true,
  soundVisualization: true,
  reducedMotion: false,
  uiSounds: true,
  gestureControl: false,

  fontSize: 'standard',
  highContrast: false,
};

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    name: 'Charon',
    gender: 'Male',
    accent: 'Neutral International',
    character: 'Deep and composed',
    tone: 'Signature JARVIS-inspired assistant voice',
    stylePrompt: 'Deep, calm, composed, intelligent futuristic assistant voice',
  },
  {
    name: 'Zephyr',
    gender: 'Female',
    accent: 'Neutral American',
    character: 'Warm and balanced',
    tone: 'Natural everyday conversation',
    stylePrompt: 'Warm, relaxed, balanced mid-range conversational voice',
  },
  {
    name: 'Kore',
    gender: 'Female',
    accent: 'Crisp International',
    character: 'Clear and articulate',
    tone: 'Teaching, research, and precision',
    stylePrompt: 'Crisp, clear, articulate and reassuring conversational voice',
  },
  {
    name: 'Fenrir',
    gender: 'Male',
    accent: 'Deep Neutral',
    character: 'Resonant and grounded',
    tone: 'Executive briefings and engineering advice',
    stylePrompt: 'Resonant, steady, grounded and confident conversational voice',
  },
  {
    name: 'Puck',
    gender: 'Male',
    accent: 'Bright Conversational',
    character: 'Upbeat and lively',
    tone: 'Creative brainstorming and quick banter',
    stylePrompt: 'Bright, upbeat, friendly and energetic conversational voice',
  },
];

export const PERSONALITY_OPTIONS: Array<{
  id: AiPersonality;
  label: string;
  description: string;
}> = [
  {
    id: 'professional',
    label: 'Professional Assistant',
    description: 'Sharp, composed, executive precision.',
  },
  {
    id: 'friendly',
    label: 'Friendly Assistant',
    description: 'Warm, natural, and encouraging everyday help.',
  },
  {
    id: 'teacher',
    label: 'Teacher',
    description: 'Clear intuition, analogies, and guided learning.',
  },
  {
    id: 'researcher',
    label: 'Researcher',
    description: 'Evidence-driven analysis with clear nuances.',
  },
  {
    id: 'developer',
    label: 'Developer',
    description: 'Clean code, debugging, and systems architecture.',
  },
  {
    id: 'creative',
    label: 'Creative Assistant',
    description: 'Original ideation, writing, and storytelling.',
  },
];

export const CHAT_RESPONSE_MODES: Array<{
  id: ChatResponseMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: 'quick', label: 'Quick Answer', shortLabel: 'Quick', description: 'Concise 2–4 sentence answers.' },
  { id: 'normal', label: 'Normal Answer', shortLabel: 'Normal', description: 'Balanced clarity and depth.' },
  { id: 'detailed', label: 'Detailed Answer', shortLabel: 'Detailed', description: 'Thorough structure with examples.' },
  { id: 'expert', label: 'Expert Explanation', shortLabel: 'Expert', description: 'Deep technical rigor and precision.' },
  { id: 'step-by-step', label: 'Step-by-Step Explanation', shortLabel: 'Step-by-Step', description: 'Clear numbered walkthroughs.' },
];

export const LANGUAGE_OPTIONS: Array<{ id: LanguageOption; label: string }> = [
  { id: 'auto', label: 'Auto-Detect (English / Hindi / Hinglish / All)' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi (हिन्दी)' },
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'ja', label: 'Japanese' },
];
