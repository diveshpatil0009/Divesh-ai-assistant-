import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Search, Trash2, X } from 'lucide-react';
import type { ConnectionState, TranscriptEntry } from '../types/voice';

interface TranscriptPanelProps {
  entries: TranscriptEntry[];
  connectionState: ConnectionState;
  onClear: () => void;
}

export function TranscriptPanel({
  entries,
  connectionState,
  onClear,
}: TranscriptPanelProps) {
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const filteredEntries = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return entries;
    return entries.filter(
      (entry) =>
        entry.text.toLowerCase().includes(trimmed) ||
        (entry.role === 'user' ? 'you' : 'divesh ai').includes(trimmed),
    );
  }, [entries, query]);

  useEffect(() => {
    if (!query.trim()) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [entries, query]);

  const handleCopy = async () => {
    if (entries.length === 0) return;
    const text = entries
      .map((e) => `[${e.timestamp}] ${e.role === 'user' ? 'You' : 'DIVESH AI'}: ${e.text}`)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleExport = () => {
    if (entries.length === 0) return;
    const text = [
      'DIVESH AI — Live Voice Transcript',
      'Created & Developed by Divesh',
      '----------------------------------------',
      '',
      ...entries.map((e) => `[${e.timestamp}] ${e.role === 'user' ? 'You' : 'DIVESH AI'}: ${e.text}`),
    ].join('\n\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `divesh-ai-voice-transcript-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-cyan-400/15">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-3.5 h-3.5 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search live captions"
            aria-label="Search live captions"
            disabled={entries.length === 0}
            className="w-full pl-5 pr-6 py-1 text-xs bg-transparent text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear filter"
              className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            disabled={entries.length === 0}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-300 hover:text-cyan-200 rounded hover:bg-white/5 transition-colors disabled:opacity-35 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={entries.length === 0}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-300 hover:text-cyan-200 rounded hover:bg-white/5 transition-colors disabled:opacity-35 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>TXT</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={entries.length === 0}
            aria-label="Clear live captions"
            className="p-1.5 text-slate-400 hover:text-red-400 rounded hover:bg-white/5 transition-colors disabled:opacity-35 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto cadence-scroll px-5 py-4">
        {entries.length === 0 ? (
          <div className="h-full flex flex-col justify-center max-w-xs mx-auto text-center py-10">
            <p className="text-sm font-medium text-slate-200">
              {connectionState === 'idle' || connectionState === 'error'
                ? 'Live voice captions appear here'
                : 'Listening for speech'}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              {connectionState === 'idle' || connectionState === 'error'
                ? 'Activate the DIVESH AI reactor to begin a real-time spoken conversation.'
                : 'Speak naturally. You can interrupt DIVESH AI at any moment.'}
            </p>
          </div>
        ) : filteredEntries.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            No captions match “{query}”.
          </p>
        ) : (
          <ol className="divide-y divide-cyan-400/10">
            {filteredEntries.map((entry) => {
              const isUser = entry.role === 'user';
              return (
                <li key={entry.id} className="py-3.5 first:pt-0">
                  <div className="flex items-baseline justify-between gap-3 mb-1">
                    <span
                      className={`text-xs font-semibold tracking-wide ${
                        isUser ? 'text-slate-100' : 'text-cyan-300'
                      }`}
                    >
                      {isUser ? 'You' : 'DIVESH AI'}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {entry.timestamp}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-200 whitespace-pre-wrap break-words">
                    {entry.text}
                    {!entry.isFinal && (
                      <span
                        className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-cyan-400/80 animate-pulse"
                        aria-hidden="true"
                      />
                    )}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
