/**
 * select-logs — pure log-entry selectors.
 *
 * An entry holds one chunk of output as the process wrote it: part of a line, or many.
 */
import { terminalText } from '@qlan-ro/mainframe-client-core/api/terminal-text';
import type { LogEntry } from '@/store/sandbox';

/**
 * Return log entries whose `scopeKey` and `name` match the given arguments.
 * Both must match exactly (strict equality).
 */
export function selectLogs(logs: ReadonlyArray<LogEntry>, scopeKey: string, name: string): LogEntry[] {
  return logs.filter((l) => l.scopeKey === scopeKey && l.name === name);
}

/** The last line with anything on it, put together from the chunks its stream sent it in. */
export function lastLine(logs: ReadonlyArray<LogEntry>): string | undefined {
  let line = '';
  let stream: LogEntry['stream'] | undefined;
  for (let i = logs.length - 1; i >= 0; i--) {
    const entry = logs[i]!;
    if (line && entry.stream !== stream) break;
    stream = entry.stream;
    line = (entry.data + line).trimEnd();
    const start = line.lastIndexOf('\n');
    if (start >= 0) return terminalText(line.slice(start + 1));
  }
  return terminalText(line) || undefined;
}
