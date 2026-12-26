import { useMemo } from 'react';
import { terminalText } from '@qlan-ro/mainframe-client-core/api/terminal-text';
import { MAX_LOG_CHUNKS, useSandboxStore, type LogEntry } from '../../store/sandbox';

const MAX_CHARS = 200_000;
const NO_LOGS: readonly LogEntry[] = [];

/** The newest output. Where older output was dropped, the first line can start inside a colour code, so it goes too. */
function newest(logs: readonly LogEntry[]): readonly LogEntry[] {
  let start = logs.length;
  for (let size = 0; start > 0 && size < MAX_CHARS; start--) size += logs[start - 1]!.text.length;
  if (start === 0 && logs.length < MAX_LOG_CHUNKS) return logs;
  const kept = logs.slice(start);
  const first = kept.findIndex(({ text }) => text.includes('\n'));
  if (first < 0) return kept;
  const { text, ...entry } = kept[first]!;
  return [{ ...entry, text: text.slice(text.indexOf('\n') + 1) }, ...kept.slice(first + 1)];
}

/** A launch's output as lines: it arrives in chunks that can end inside a line or a colour code. */
export function consoleLines(logs: readonly LogEntry[]): LogEntry[] {
  const streams: LogEntry[] = [];
  for (const entry of newest(logs)) {
    const last = streams[streams.length - 1];
    if (last?.level === entry.level) last.text += entry.text;
    else streams.push({ ...entry });
  }
  return streams.flatMap(({ text, ...entry }) =>
    terminalText(text)
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => ({ ...entry, text: line })),
  );
}

export function useConsoleLines(key: string | null): LogEntry[] {
  const logs = useSandboxStore((s) => (key === null ? NO_LOGS : (s.logs.get(key) ?? NO_LOGS)));
  return useMemo(() => consoleLines(logs), [logs]);
}
