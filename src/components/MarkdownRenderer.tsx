import { Fragment, useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
}

const CODE_KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default',
  'delete', 'do', 'elif', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'fn', 'for',
  'from', 'func', 'function', 'if', 'implements', 'import', 'in', 'interface', 'let', 'match',
  'new', 'none', 'null', 'package', 'private', 'protected', 'pub', 'public', 'raise', 'return',
  'select', 'static', 'struct', 'super', 'switch', 'this', 'throw', 'true', 'try', 'type',
  'typeof', 'undefined', 'use', 'var', 'void', 'where', 'while', 'with', 'yield',
]);

function highlightCodeLine(line: string): Array<{ text: string; className?: string }> {
  const tokens: Array<{ text: string; className?: string }> = [];
  // Matches comments, strings, numbers, identifiers, or single symbols
  const regex = /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ text: line.slice(lastIdx, match.index) });
    }
    const token = match[0];
    if (token.startsWith('//') || token.startsWith('#')) {
      tokens.push({ text: token, className: 'text-slate-500 italic' });
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      tokens.push({ text: token, className: 'text-emerald-300' });
    } else if (/^\d/.test(token)) {
      tokens.push({ text: token, className: 'text-amber-300' });
    } else if (CODE_KEYWORDS.has(token.toLowerCase())) {
      tokens.push({ text: token, className: 'text-cyan-300 font-medium' });
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(token)) {
      tokens.push({ text: token, className: 'text-blue-300' });
    } else {
      tokens.push({ text: token, className: 'text-slate-100' });
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < line.length) {
    tokens.push({ text: line.slice(lastIdx) });
  }
  return tokens;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const lines = code.replace(/\n$/, '').split('\n');

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-cyan-400/20 bg-[#040915]">
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-cyan-400/15 bg-[#081226]">
        <span className="font-mono text-[11px] text-cyan-300/90 lowercase">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-cyan-200 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto cadence-scroll font-mono text-[12.5px] leading-relaxed text-slate-100">
        <code>
          {lines.map((line, idx) => (
            <div key={idx} className="table-row">
              <span className="table-cell pr-4 text-right select-none text-slate-600 tabular-nums text-[11px]">
                {idx + 1}
              </span>
              <span className="table-cell whitespace-pre">
                {highlightCodeLine(line).map((tok, tIdx) => (
                  <span key={tIdx} className={tok.className}>
                    {tok.text}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

function renderInline(text: string): Array<string | ReturnType<typeof Fragment>> {
  const parts: Array<string | ReturnType<typeof Fragment>> = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const raw = match[0];
    const key = `inl-${keyCounter++}`;
    if (raw.startsWith('**') && raw.endsWith('**')) {
      parts.push(
        <strong key={key} className="font-semibold text-slate-50">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      parts.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-400/20 font-mono text-[0.88em] text-cyan-200"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      parts.push(
        <em key={key} className="italic text-slate-200">
          {raw.slice(1, -1)}
        </em>,
      );
    } else if (raw.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(raw);
      if (linkMatch) {
        parts.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-300 underline decoration-cyan-400/40 hover:decoration-cyan-300 underline-offset-2"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        parts.push(raw);
      }
    }
    lastIdx = pattern.lastIndex;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

export function MarkdownRenderer({ content, isStreaming }: MarkdownRendererProps) {
  // Split fenced code blocks first so inline markdown never corrupts code
  const segments: Array<{ type: 'code' | 'text'; lang?: string; value: string }> = [];
  const fenceRegex = /```([A-Za-z0-9_+#.-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: content.slice(lastIndex, match.index) });
    }
    segments.push({ type: 'code', lang: match[1] || 'text', value: match[2] });
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < content.length) {
    segments.push({ type: 'text', value: content.slice(lastIndex) });
  }

  return (
    <div className="space-y-2.5 leading-relaxed text-slate-200 break-words">
      {segments.map((seg, sIdx) => {
        if (seg.type === 'code') {
          return <CodeBlock key={sIdx} language={seg.lang || 'code'} code={seg.value} />;
        }

        const blocks = seg.value.split(/\n{2,}/);
        return (
          <Fragment key={sIdx}>
            {blocks.map((block, bIdx) => {
              const trimmed = block.trim();
              if (!trimmed) return null;

              const lines = trimmed.split('\n');

              // Heading
              if (lines.length === 1 && /^#{1,3}\s+/.test(trimmed)) {
                const level = trimmed.match(/^#+/)?.[0].length ?? 2;
                const text = trimmed.replace(/^#{1,3}\s+/, '');
                const cls =
                  level === 1
                    ? 'font-display text-lg font-semibold text-white pt-1'
                    : level === 2
                      ? 'font-display text-base font-semibold text-cyan-100 pt-1'
                      : 'text-sm font-semibold text-cyan-200 pt-0.5';
                return (
                  <div key={bIdx} className={cls}>
                    {renderInline(text)}
                  </div>
                );
              }

              // Unordered list
              if (lines.every((l) => /^[-*•]\s+/.test(l.trim()))) {
                return (
                  <ul key={bIdx} className="list-disc pl-5 space-y-1.5 text-slate-200">
                    {lines.map((l, lIdx) => (
                      <li key={lIdx}>{renderInline(l.trim().replace(/^[-*•]\s+/, ''))}</li>
                    ))}
                  </ul>
                );
              }

              // Ordered list
              if (lines.every((l) => /^\d+[.)]\s+/.test(l.trim()))) {
                return (
                  <ol key={bIdx} className="list-decimal pl-5 space-y-1.5 text-slate-200">
                    {lines.map((l, lIdx) => (
                      <li key={lIdx}>{renderInline(l.trim().replace(/^\d+[.)]\s+/, ''))}</li>
                    ))}
                  </ol>
                );
              }

              // Paragraph (preserving single line breaks)
              return (
                <p key={bIdx} className="whitespace-pre-wrap">
                  {lines.map((line, lIdx) => (
                    <Fragment key={lIdx}>
                      {lIdx > 0 && <br />}
                      {renderInline(line)}
                    </Fragment>
                  ))}
                </p>
              );
            })}
          </Fragment>
        );
      })}
      {isStreaming && (
        <span
          className="inline-block w-2 h-4 ml-1 align-middle bg-cyan-400 animate-pulse rounded-[1px]"
          aria-hidden="true"
        />
      )}
    </div>
  );
}
