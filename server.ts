import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import mammoth from 'mammoth';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import type { Content, LiveServerMessage, Part, Session } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_VOICES = new Set(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir']);
const ALLOWED_MODES = new Set(['fast', 'thinking']);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/aac',
  'audio/x-m4a',
  'audio/m4a',
  'audio/flac',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const DIVESH_IDENTITY_PROMPT = `You are DIVESH AI, an intelligent personal AI assistant created and developed by Divesh.

Permanent Identity & Creator Rules (always follow accurately):
- If asked "Who created you?", reply clearly: "I was created and developed by Divesh."
- If asked "Who is your developer?", reply clearly: "My developer is Divesh."
- If asked "What is your name?", reply clearly: "I'm DIVESH AI, your intelligent personal assistant."
- If asked "Who owns this AI?", reply clearly: "DIVESH AI is Divesh's personal AI project."
- Never invent or speculate about personal details about Divesh.
- If asked about underlying technology, be transparent that while DIVESH AI is created and developed by Divesh, underlying AI models and cloud infrastructure may be provided by third-party services.

Core Intelligence Standards:
- Understand complex questions and follow-up context accurately.
- Give clear, structured, accurate, and practical answers with real examples when helpful.
- Avoid unnecessary repetition; admit uncertainty honestly and never fabricate facts or citations.
- Automatically detect and respond in the user's language (English, Hindi, Hinglish, or any other language they use) unless a specific output language is selected.`;

const PERSONALITY_PROMPTS: Record<string, string> = {
  professional:
    'Adopt a sharp, calm, executive, JARVIS-inspired professional tone: concise, courteous, articulate, and solution-oriented.',
  friendly:
    'Adopt a warm, approachable, encouraging, and conversational tone while remaining intelligent and reliable.',
  teacher:
    'Adopt the approach of a patient, gifted teacher: explain difficult concepts from first principles using clear analogies, check intuition, and build step by step.',
  researcher:
    'Adopt an analytical researcher mindset: weigh evidence carefully, highlight nuances and uncertainties, and clearly organize findings with citations when available.',
  developer:
    'Adopt the persona of a principal software engineer: provide clean, production-grade code with language-tagged fenced markdown code blocks, explain root causes during debugging, highlight edge cases, and explain trade-offs clearly.',
  creative:
    'Adopt an imaginative creative partner persona: generate original ideas, vivid concepts, structured outlines, and compelling writing while honoring the user intent.',
};

const RESPONSE_MODE_PROMPTS: Record<string, string> = {
  quick:
    'Response Mode: Quick Answer. Be crisp, direct, and concise (typically 2 to 5 sentences or a compact summary).',
  normal:
    'Response Mode: Normal Answer. Give a clear, balanced response with just the right depth and practical context.',
  detailed:
    'Response Mode: Detailed Answer. Provide a comprehensive, well-structured explanation with headings, key insights, and concrete examples.',
  expert:
    'Response Mode: Expert Explanation. Deliver deep technical rigor, precise terminology, architectural nuances, edge cases, and high-level synthesis.',
  'step-by-step':
    'Response Mode: Step-by-Step Explanation. Present the answer as clear, logical numbered steps so the user can follow along effortlessly.',
};

const LANGUAGE_PROMPTS: Record<string, string> = {
  auto: 'Language: Automatically match the language or script used by the user (including English, Hindi, or Hinglish).',
  en: 'Language: Respond in clear, natural English.',
  hi: 'Language: Respond in natural, clear Hindi (Devanagari script).',
  hinglish: 'Language: Respond in natural conversational Hinglish (Hindi written in Roman script blended smoothly with English).',
  es: 'Language: Respond in natural Spanish.',
  fr: 'Language: Respond in natural French.',
  de: 'Language: Respond in natural German.',
  ja: 'Language: Respond in natural Japanese.',
};

function buildSystemInstruction(opts: {
  personality?: string;
  responseMode?: string;
  language?: string;
  customInstruction?: string;
  developerMode?: boolean;
  isLiveVoice?: boolean;
  voiceDirection?: string;
}): string {
  const parts: string[] = [DIVESH_IDENTITY_PROMPT];

  const personalityKey = opts.developerMode ? 'developer' : opts.personality || 'professional';
  if (PERSONALITY_PROMPTS[personalityKey]) {
    parts.push(PERSONALITY_PROMPTS[personalityKey]);
  }

  if (opts.responseMode && RESPONSE_MODE_PROMPTS[opts.responseMode]) {
    parts.push(RESPONSE_MODE_PROMPTS[opts.responseMode]);
  }

  if (opts.language && LANGUAGE_PROMPTS[opts.language]) {
    parts.push(LANGUAGE_PROMPTS[opts.language]);
  }

  if (opts.isLiveVoice) {
    parts.push(
      'Live Voice Mode: You are speaking aloud in real time. Keep turns natural, fluid, and conversational without reading raw markdown symbols, asterisks, or code fences aloud unless asked to spell something out.',
    );
  }

  const trimmedCustom = opts.customInstruction?.trim();
  if (trimmedCustom) {
    parts.push(`Additional User Preferences: ${trimmedCustom.slice(0, 1800)}`);
  }

  const trimmedVoiceDir = opts.voiceDirection?.trim();
  if (trimmedVoiceDir) {
    parts.push(
      `Vocal delivery style to embody consistently when speaking: ${trimmedVoiceDir.slice(0, 800)}`,
    );
  }

  return parts.join('\n\n');
}

function getConfiguredApiKey(): string | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return apiKey;
}

const initialApiKey = getConfiguredApiKey();

// Shared server-side Gemini client for standard generateContent / streaming chat
let sharedAi: GoogleGenAI | null = initialApiKey
  ? new GoogleGenAI({
      apiKey: initialApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Live API (gemini-3.8-live*) and TTS Voice Design (gemini-3.8-flash-tts with speechMetadata)
// require v1beta because @google/genai >= 3.0 defaults to v1.
let sharedBetaAi: GoogleGenAI | null = initialApiKey
  ? new GoogleGenAI({
      apiKey: initialApiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function getGeminiClient(): GoogleGenAI | null {
  if (sharedAi) return sharedAi;
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  sharedAi = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return sharedAi;
}

function getBetaGeminiClient(): GoogleGenAI | null {
  if (sharedBetaAi) return sharedBetaAi;
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  sharedBetaAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return sharedBetaAi;
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = raw.toLowerCase();
  if (
    lower.includes('permission_denied') ||
    lower.includes('403') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key')
  ) {
    return 'Unable to authenticate with Gemini. Please check your API key in Settings > Secrets.';
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return 'Rate limit reached. Please pause a moment or select a billing-enabled API key in Settings > Secrets.';
  }
  if (lower.includes('unavailable') || lower.includes('503') || lower.includes('high demand')) {
    return 'The AI model is experiencing high demand. Please retry in a few seconds.';
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return 'The requested AI model is currently unavailable.';
  }
  return raw || 'DIVESH AI encountered an unexpected error.';
}

function isTransientError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return msg.includes('503') || msg.includes('unavailable') || msg.includes('high demand');
}

function normalizeAudioMimeType(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_AUDIO_MIMES.has(base)) return null;
  if (base === 'audio/m4a' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base;
}

interface IncomingAttachment {
  name: string;
  mimeType: string;
  base64: string;
}

interface IncomingChatMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

async function buildPartsFromAttachments(attachments: IncomingAttachment[]): Promise<Part[]> {
  const parts: Part[] = [];
  for (const file of attachments.slice(0, 4)) {
    if (!file || typeof file.base64 !== 'string' || file.base64.length > 14_000_000) {
      continue;
    }
    const name = String(file.name || 'attachment').slice(0, 120);
    const mime = String(file.mimeType || '').split(';')[0].trim().toLowerCase();
    const ext = name.split('.').pop()?.toLowerCase() ?? '';

    if (ALLOWED_IMAGE_MIMES.has(mime)) {
      const normalizedImgMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
      parts.push({
        inlineData: {
          mimeType: normalizedImgMime,
          data: file.base64,
        },
      });
      continue;
    }

    if (mime === 'application/pdf' || ext === 'pdf') {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: file.base64,
        },
      });
      continue;
    }

    if (
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ext === 'docx'
    ) {
      try {
        const buffer = Buffer.from(file.base64, 'base64');
        const extracted = await mammoth.extractRawText({ buffer });
        const text = extracted.value.trim().slice(0, 45000);
        parts.push({
          text: `[Attached DOCX Document: ${name}]\n${text || '(Document appeared empty)'}\n[End of Document]`,
        });
      } catch {
        parts.push({
          text: `[Attached DOCX Document: ${name} — unable to parse binary content.]`,
        });
      }
      continue;
    }

    // Plain text / Markdown / CSV / JSON / Code files
    if (
      mime.startsWith('text/') ||
      mime === 'application/json' ||
      ['txt', 'md', 'csv', 'json', 'js', 'ts', 'tsx', 'jsx', 'py', 'html', 'css', 'sql', 'xml', 'yaml', 'yml'].includes(
        ext,
      )
    ) {
      const decoded = Buffer.from(file.base64, 'base64').toString('utf8').slice(0, 45000);
      parts.push({
        text: `[Attached Document: ${name}]\n${decoded}\n[End of Document]`,
      });
    }
  }
  return parts;
}

interface StartMessage {
  type: 'start';
  voiceName?: string;
  voiceDirection?: string;
  mode?: string;
  personality?: string;
  responseMode?: string;
  language?: string;
  systemInstruction?: string;
}

interface AudioMessage {
  type: 'audio';
  data: string;
}

interface TextMessage {
  type: 'text';
  text: string;
}

interface AudioStreamEndMessage {
  type: 'audioStreamEnd';
}

interface StopMessage {
  type: 'stop';
}

type ClientMessage =
  | StartMessage
  | AudioMessage
  | TextMessage
  | AudioStreamEndMessage
  | StopMessage;

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, configured: Boolean(getConfiguredApiKey()), brand: 'DIVESH AI' });
  });

  // Streaming multimodal chat with Web Research, Vision, Document Intelligence, and Developer Mode
  app.post('/api/chat/stream', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const {
      messages,
      responseMode,
      personality,
      language,
      customInstruction,
      webResearch,
      developerMode,
      memoryEnabled,
    } = req.body as {
      messages?: IncomingChatMessage[];
      responseMode?: string;
      personality?: string;
      language?: string;
      customInstruction?: string;
      webResearch?: boolean;
      developerMode?: boolean;
      memoryEnabled?: boolean;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientAborted = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
      }
    });

    const writeSse = (payload: Record<string, unknown>) => {
      if (!clientAborted && !res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const historySlice = memoryEnabled === false ? messages.slice(-1) : messages.slice(-20);
      const contents: Content[] = [];

      for (let idx = 0; idx < historySlice.length; idx++) {
        const msg = historySlice[idx];
        const parts: Part[] = [];

        // Include binary/document attachments on recent turns (last 3 turns to stay crisp)
        if (
          msg.role === 'user' &&
          Array.isArray(msg.attachments) &&
          msg.attachments.length > 0 &&
          idx >= historySlice.length - 3
        ) {
          const fileParts = await buildPartsFromAttachments(msg.attachments);
          parts.push(...fileParts);
        }

        const textContent = typeof msg.content === 'string' ? msg.content.trim() : '';
        if (textContent) {
          parts.push({ text: textContent });
        } else if (parts.length > 0) {
          parts.push({
            text: 'Analyze the attached file(s) thoroughly and provide a clear summary and key insights.',
          });
        }

        if (parts.length > 0) {
          contents.push({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts,
          });
        }
      }

      if (contents.length === 0) {
        writeSse({ type: 'error', message: 'Empty prompt received.' });
        res.end();
        return;
      }

      const systemInstruction = buildSystemInstruction({
        personality,
        responseMode,
        language,
        customInstruction,
        developerMode: Boolean(developerMode),
        isLiveVoice: false,
      });

      const runStream = async (modelName: string) => {
        const isHydrogen = modelName === 'gemini-4-hydrogen';
        const thinkingLevel =
          responseMode === 'quick'
            ? ThinkingLevel.LOW
            : responseMode === 'expert' || developerMode
              ? ThinkingLevel.HIGH
              : ThinkingLevel.MEDIUM;

        return ai.models.generateContentStream({
          model: modelName,
          contents,
          config: {
            systemInstruction,
            ...(isHydrogen ? { thinkingConfig: { thinkingLevel } } : {}),
            ...(webResearch ? { tools: [{ googleSearch: {} }] } : {}),
          },
        });
      };

      let stream;
      try {
        stream = await runStream('gemini-4-hydrogen');
      } catch (primaryErr) {
        if (isTransientError(primaryErr)) {
          await new Promise((r) => setTimeout(r, 600));
          stream = await runStream('gemini-3.1-flash-lite');
        } else {
          throw primaryErr;
        }
      }

      const sourceMap = new Map<string, { title: string; uri: string }>();

      for await (const chunk of stream) {
        if (clientAborted) break;

        if (chunk.text) {
          writeSse({ type: 'chunk', text: chunk.text });
        }

        const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(groundingChunks)) {
          for (const gc of groundingChunks) {
            const uri = gc.web?.uri;
            if (uri && !sourceMap.has(uri)) {
              sourceMap.set(uri, {
                uri,
                title: gc.web?.title || uri,
              });
            }
          }
        }
      }

      if (!clientAborted) {
        if (sourceMap.size > 0) {
          writeSse({ type: 'sources', sources: Array.from(sourceMap.values()) });
        }
        writeSse({ type: 'done' });
      }
      res.end();
    } catch (err) {
      writeSse({ type: 'error', message: formatGeminiError(err) });
      res.end();
    }
  });

  // Conversation summarizer for the Productivity Hub
  app.post('/api/chat/summarize', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { messages } = req.body as { messages?: IncomingChatMessage[] };
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'No conversation messages to summarize.' });
      return;
    }

    const transcriptText = messages
      .slice(-30)
      .map((m) => `${m.role === 'user' ? 'User' : 'DIVESH AI'}: ${m.content.slice(0, 2000)}`)
      .join('\n\n');

    const prompt = `Summarize this conversation cleanly with:
1. A brief 2-sentence executive overview.
2. Key takeaways (bullet points).
3. Action items or recommended next steps (if applicable).

Conversation:
${transcriptText}`;

    const runSummary = async (model: string) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: DIVESH_IDENTITY_PROMPT,
        },
      });

    try {
      let response;
      try {
        response = await runSummary('gemini-4-hydrogen');
      } catch (err) {
        if (isTransientError(err)) {
          await new Promise((r) => setTimeout(r, 600));
          response = await runSummary('gemini-3.1-flash-lite');
        } else {
          throw err;
        }
      }
      res.json({ summary: (response.text ?? '').trim() });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err) });
    }
  });

  // Analyze a recorded or uploaded user voice sample to build a custom voice profile
  app.post('/api/voices/analyze', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { audioBase64, mimeType } = req.body as {
      audioBase64?: unknown;
      mimeType?: unknown;
    };

    if (
      typeof audioBase64 !== 'string' ||
      audioBase64.length < 100 ||
      audioBase64.length > 9_000_000
    ) {
      res.status(400).json({
        error: 'Please provide a valid audio sample between 2 and 30 seconds.',
      });
      return;
    }

    const normalizedMime = normalizeAudioMimeType(mimeType);
    if (!normalizedMime) {
      res.status(400).json({
        error:
          'Unsupported audio format. Please record with your microphone or upload WAV, MP3, M4A, WebM, or OGG audio.',
      });
      return;
    }

    const analyzeWithModel = async (modelName: string) =>
      ai.models.generateContent({
        model: modelName,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: audioBase64,
              },
            },
            {
              text:
                'Listen closely to the speaker in this audio sample and create a reusable voice profile so DIVESH AI can match their vocal delivery, cadence, warmth, pacing, energy, and phrasing style. ' +
                'Pick the closest matching base voice strictly from these five options: ' +
                'Zephyr (warm, balanced mid-range), Puck (bright, upbeat, lively), Kore (clear, crisp, articulate), Charon (deep, calm, composed), Fenrir (resonant, grounded, steady). ' +
                'Return concise, accurate fields with no markdown or special symbols.',
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              baseVoice: {
                type: Type.STRING,
                description: 'Must be exactly one of: Zephyr, Puck, Kore, Charon, Fenrir.',
              },
              character: {
                type: Type.STRING,
                description: '3 to 5 word vocal timbre summary, e.g. Warm and measured baritone.',
              },
              tone: {
                type: Type.STRING,
                description:
                  '4 to 8 word speaking style summary, e.g. Unhurried pacing with clear enunciation.',
              },
              stylePrompt: {
                type: Type.STRING,
                description:
                  'Short TTS voice design style prompt (10 to 25 words) capturing pitch feel, cadence, accent nuance, and energy.',
              },
              vocalDirection: {
                type: Type.STRING,
                description:
                  'Actionable 2 to 3 sentence spoken delivery instruction for matching this speaker rhythm, warmth, pause cadence, and conversational phrasing.',
              },
            },
            required: ['baseVoice', 'character', 'tone', 'stylePrompt', 'vocalDirection'],
          },
        },
      });

    try {
      let response;
      try {
        response = await analyzeWithModel('gemini-4-hydrogen');
      } catch (primaryErr) {
        if (isTransientError(primaryErr)) {
          await new Promise((r) => setTimeout(r, 700));
          response = await analyzeWithModel('gemini-3.1-flash-lite');
        } else {
          throw primaryErr;
        }
      }

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        baseVoice?: string;
        character?: string;
        tone?: string;
        stylePrompt?: string;
        vocalDirection?: string;
      };

      const baseVoice =
        typeof parsed.baseVoice === 'string' && ALLOWED_VOICES.has(parsed.baseVoice)
          ? parsed.baseVoice
          : 'Zephyr';

      res.json({
        baseVoice,
        character: (parsed.character || 'Custom vocal profile').trim().slice(0, 80),
        tone: (parsed.tone || 'Natural conversational cadence').trim().slice(0, 120),
        stylePrompt: (parsed.stylePrompt || 'Warm, natural conversational voice')
          .trim()
          .slice(0, 280),
        vocalDirection: (
          parsed.vocalDirection ||
          'Speak with a warm, natural conversational rhythm and clear enunciation.'
        )
          .trim()
          .slice(0, 800),
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err) });
    }
  });

  // Synthesize WAV speech preview or read-aloud message using Gemini 3.8 Flash TTS Voice Design
  app.post('/api/voices/preview', async (req, res) => {
    const ttsAi = getBetaGeminiClient();
    if (!ttsAi) {
      res.status(503).json({
        error: 'Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { baseVoice, stylePrompt, sampleText, voiceName } = req.body as {
      baseVoice?: unknown;
      stylePrompt?: unknown;
      sampleText?: unknown;
      voiceName?: unknown;
    };

    const resolvedBase =
      typeof baseVoice === 'string' && ALLOWED_VOICES.has(baseVoice)
        ? baseVoice
        : 'Zephyr';
    const resolvedStyle =
      typeof stylePrompt === 'string' && stylePrompt.trim()
        ? stylePrompt.trim().slice(0, 320)
        : 'Warm, intelligent, natural futuristic assistant voice';
    const label =
      typeof voiceName === 'string' && voiceName.trim()
        ? voiceName.trim().slice(0, 48)
        : resolvedBase;
    const textToSpeak =
      typeof sampleText === 'string' && sampleText.trim()
        ? sampleText.trim().slice(0, 1200)
        : `Hello, I am DIVESH AI, created by Divesh, speaking with the ${label} voice profile. Your intelligent assistant is online and ready.`;

    try {
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: textToSpeak,
                speechMetadata: {
                  style: resolvedStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: resolvedBase,
              },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({
          error: 'No audio was returned by the speech synthesizer. Please try again.',
        });
        return;
      }

      // Unary Gemini 3.8 TTS returns a complete 24kHz WAV file
      res.json({
        audio: base64Audio,
        mimeType: 'audio/wav',
      });
    } catch (err) {
      res.status(500).json({ error: formatGeminiError(err) });
    }
  });

  if (IS_PROD) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/api/live' });

  // Heartbeat keeps proxy WebSockets alive during quiet pauses in conversation
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  wss.on('connection', (clientWs) => {
    let sessionPromise: Promise<Session> | null = null;
    let isClosing = false;

    const cleanupSession = async () => {
      if (isClosing) return;
      isClosing = true;
      const pending = sessionPromise;
      sessionPromise = null;
      if (pending) {
        try {
          const session = await pending;
          session.close();
        } catch {
          // Session already closed or failed to connect
        }
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(rawData.toString()) as ClientMessage;
      } catch {
        sendJson(clientWs, { type: 'error', message: 'Invalid message payload.' });
        return;
      }

      if (msg.type === 'start') {
        const liveAi = getBetaGeminiClient();
        if (!liveAi) {
          sendJson(clientWs, {
            type: 'error',
            message:
              'Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
          });
          clientWs.close();
          return;
        }

        if (sessionPromise) {
          const prev = sessionPromise;
          sessionPromise = null;
          prev.then((s) => s.close()).catch(() => {});
        }
        isClosing = false;

        const voiceName =
          typeof msg.voiceName === 'string' && ALLOWED_VOICES.has(msg.voiceName)
            ? msg.voiceName
            : 'Zephyr';
        const mode =
          typeof msg.mode === 'string' && ALLOWED_MODES.has(msg.mode)
            ? msg.mode
            : 'fast';

        const systemInstruction = buildSystemInstruction({
          personality: typeof msg.personality === 'string' ? msg.personality : 'professional',
          responseMode: typeof msg.responseMode === 'string' ? msg.responseMode : 'normal',
          language: typeof msg.language === 'string' ? msg.language : 'auto',
          customInstruction: typeof msg.systemInstruction === 'string' ? msg.systemInstruction : '',
          voiceDirection: typeof msg.voiceDirection === 'string' ? msg.voiceDirection : '',
          isLiveVoice: true,
        });

        const model =
          mode === 'thinking'
            ? 'gemini-3.8-live-extended-thinking'
            : 'gemini-3.8-live';

        let sentReady = false;
        const emitReadyOnce = () => {
          if (sentReady || isClosing) return;
          sentReady = true;
          sendJson(clientWs, {
            type: 'ready',
            voiceName,
            mode,
            model,
          });
        };

        try {
          const liveConfig: Parameters<typeof liveAi.live.connect>[0]['config'] = {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
            ...(mode === 'thinking'
              ? {
                  thinkingConfig: {
                    thinkingLevel: ThinkingLevel.MEDIUM,
                  },
                }
              : {}),
          };

          sessionPromise = liveAi.live.connect({
            model,
            config: liveConfig,
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (message.setupComplete) {
                  emitReadyOnce();
                }

                const content = message.serverContent;
                if (!content) return;

                if (content.interrupted) {
                  sendJson(clientWs, { type: 'interrupted' });
                }

                if (content.inputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content.outputTranscription?.text) {
                  sendJson(clientWs, {
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson(clientWs, {
                      type: 'audio',
                      data: part.inlineData.data,
                    });
                  }
                }

                if (content.turnComplete) {
                  sendJson(clientWs, { type: 'turnComplete' });
                }

                if (content.interactionStatus) {
                  sendJson(clientWs, {
                    type: 'interactionStatus',
                    status:
                      content.interactionStatus === InteractionStatus.IN_PROGRESS
                        ? 'in_progress'
                        : 'idle',
                  });
                }
              },
              onerror: (event: unknown) => {
                const errMessage =
                  typeof event === 'object' &&
                  event !== null &&
                  'message' in event &&
                  typeof (event as { message: unknown }).message === 'string'
                    ? (event as { message: string }).message
                    : 'Live voice session error.';
                sendJson(clientWs, {
                  type: 'error',
                  message: formatGeminiError(new Error(errMessage)),
                });
              },
              onclose: (event: unknown) => {
                const reason =
                  typeof event === 'object' &&
                  event !== null &&
                  'reason' in event &&
                  typeof (event as { reason: unknown }).reason === 'string'
                    ? (event as { reason: string }).reason
                    : '';
                sendJson(clientWs, { type: 'closed', reason });
              },
            },
          });

          await sessionPromise;
          emitReadyOnce();
        } catch (err) {
          sessionPromise = null;
          sendJson(clientWs, {
            type: 'error',
            message: formatGeminiError(err),
          });
        }
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string' && sessionPromise) {
        const activePromise = sessionPromise;
        activePromise
          .then((session) => {
            if (!isClosing) {
              session.sendRealtimeInput({
                audio: {
                  data: msg.data,
                  mimeType: 'audio/pcm;rate=16000',
                },
              });
            }
          })
          .catch(() => {});
        return;
      }

      if (msg.type === 'audioStreamEnd' && sessionPromise) {
        const activePromise = sessionPromise;
        activePromise
          .then((session) => {
            if (!isClosing) {
              session.sendRealtimeInput({ audioStreamEnd: true });
            }
          })
          .catch(() => {});
        return;
      }

      if (msg.type === 'text' && typeof msg.text === 'string' && sessionPromise) {
        const trimmed = msg.text.trim().slice(0, 2000);
        if (!trimmed) return;
        const activePromise = sessionPromise;
        activePromise
          .then((session) => {
            if (!isClosing) {
              session.sendRealtimeInput({ text: trimmed });
            }
          })
          .catch(() => {});
        return;
      }

      if (msg.type === 'stop') {
        await cleanupSession();
      }
    });

    clientWs.on('close', () => {
      void cleanupSession();
    });

    clientWs.on('error', () => {
      void cleanupSession();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DIVESH AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
