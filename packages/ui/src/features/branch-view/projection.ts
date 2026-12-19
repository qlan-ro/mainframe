import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { Frame } from './frames';

type Row = Frame['rows'][number];
function textRows(message: TranscriptMessageLike, rows: Row[]) {
  if (message.role === 'system') return;
  const parts =
    typeof message.content === 'string' ? [{ type: 'text' as const, text: message.content }] : message.content;
  for (const part of parts) {
    if (part.type === 'text' && part.text) {
      rows.push({ id: String(rows.length), role: message.role, text: part.text, complete: true });
    }
    if (part.type === 'tool-call' && message.role === 'assistant') {
      const output = typeof part.result === 'string' ? part.result : '';
      rows.push({
        id: String(rows.length),
        role: 'tool',
        text: [part.toolName, output].filter(Boolean).join('\n'),
        complete: true,
      });
    }
  }
}

export function visibleRows(messages: readonly TranscriptMessageLike[], running: boolean) {
  const rows: Row[] = [];
  let last = -1;
  for (const message of messages) {
    if (message.role === 'user') last = rows.length;
    textRows(message, rows);
  }
  if (running || !rows.slice(Math.max(0, last)).some((row) => row.role === 'assistant')) {
    for (const row of rows.slice(Math.max(0, last))) row.complete = false;
  }
  return rows;
}
