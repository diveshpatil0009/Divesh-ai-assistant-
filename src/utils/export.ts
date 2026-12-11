import type { Conversation } from '../types/voice';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportConversationAsTxt(conversation: Conversation): void {
  const header = [
    'DIVESH AI — Conversation Export',
    'Created & Developed by Divesh',
    `Title: ${conversation.title}`,
    `Exported: ${new Date().toLocaleString()}`,
    '------------------------------------------------------------',
    '',
  ].join('\n');

  const body = conversation.messages
    .map((m) => {
      const speaker = m.role === 'user' ? 'YOU' : 'DIVESH AI';
      const sources =
        m.sources && m.sources.length > 0
          ? `\nSources:\n${m.sources.map((s) => `- ${s.title}: ${s.uri}`).join('\n')}`
          : '';
      return `[${m.timestamp}] ${speaker}:\n${m.content}${sources}`;
    })
    .join('\n\n------------------------------------------------------------\n\n');

  const blob = new Blob([header + body], { type: 'text/plain;charset=utf-8' });
  const slug = conversation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'chat';
  downloadBlob(blob, `divesh-ai-${slug}.txt`);
}

function escapePdfText(text: string): string {
  // Keep ASCII-safe characters for standard Helvetica PDF stream and escape delimiters
  const ascii = text.replace(/[^\x20-\x7E]/g, (ch) => {
    if (ch === '—' || ch === '–') return '-';
    if (ch === '“' || ch === '”') return '"';
    if (ch === '‘' || ch === '’') return "'";
    if (ch === '•') return '*';
    return ' ';
  });
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLines(text: string, maxChars: number): string[] {
  const output: string[] = [];
  for (const rawParagraph of text.split(/\r?\n/)) {
    if (!rawParagraph.trim()) {
      output.push('');
      continue;
    }
    const words = rawParagraph.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        output.push(current);
        current = word;
      }
    }
    if (current) output.push(current);
  }
  return output;
}

/**
 * Generate a clean, valid, multi-page downloadable PDF without popups or external dependencies.
 */
export function exportConversationAsPdf(conversation: Conversation): void {
  const allLines: string[] = [
    'DIVESH AI - CONVERSATION TRANSCRIPT',
    'Created & Developed by Divesh | Your Intelligence. Your Assistant. Your Future.',
    `Session: ${conversation.title}`,
    `Exported: ${new Date().toLocaleString()}`,
    '========================================================================',
    '',
  ];

  for (const m of conversation.messages) {
    const speaker = m.role === 'user' ? 'YOU' : 'DIVESH AI';
    allLines.push(`[${m.timestamp}] ${speaker}`);
    allLines.push(...wrapLines(m.content, 82));
    if (m.sources && m.sources.length > 0) {
      allLines.push('Sources:');
      for (const s of m.sources) {
        allLines.push(...wrapLines(`- ${s.title} (${s.uri})`, 80));
      }
    }
    allLines.push('');
  }

  const linesPerPage = 48;
  const pages: string[][] = [];
  for (let i = 0; i < allLines.length; i += linesPerPage) {
    pages.push(allLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['DIVESH AI — Empty conversation']);

  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjStart = 4;
  const pageRefs: string[] = [];
  for (let p = 0; p < pages.length; p++) {
    pageRefs.push(`${pageObjStart + p * 2} 0 R`);
  }
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>\nendobj\n`,
  );
  objects.push(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  );

  for (let p = 0; p < pages.length; p++) {
    const pageId = pageObjStart + p * 2;
    const contentId = pageId + 1;
    const pageLines = pages[p];

    const streamOps: string[] = ['BT', '/F1 10 Tf', '14 TL', '48 756 Td'];
    pageLines.forEach((line, idx) => {
      if (idx === 0) {
        streamOps.push(`(${escapePdfText(line)}) Tj`);
      } else {
        streamOps.push(`T* (${escapePdfText(line)}) Tj`);
      }
    });
    streamOps.push('ET');
    const streamStr = streamOps.join('\n');

    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream\nendobj\n`,
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  const slug = conversation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'chat';
  downloadBlob(blob, `divesh-ai-${slug}.pdf`);
}

let chimeCtx: AudioContext | null = null;

/**
 * Play subtle, crisp futuristic HUD feedback tones via Web Audio API when UI sounds are enabled.
 */
export function playHudTone(kind: 'boot' | 'click' | 'notify' | 'ready' | 'error'): void {
  if (typeof window === 'undefined') return;
  try {
    if (!chimeCtx) {
      chimeCtx = new AudioContext();
    }
    if (chimeCtx.state === 'suspended') {
      void chimeCtx.resume();
    }
    const now = chimeCtx.currentTime;
    const osc = chimeCtx.createOscillator();
    const gain = chimeCtx.createGain();
    osc.connect(gain);
    gain.connect(chimeCtx.destination);

    if (kind === 'click') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.045);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.start(now);
      osc.stop(now + 0.06);
    } else if (kind === 'ready' || kind === 'boot') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.exponentialRampToValueAtTime(720, now + 0.22);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (kind === 'notify') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.09);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.16);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.2);
    }
  } catch {
    // Ignore audio context autoplay restrictions
  }
}
