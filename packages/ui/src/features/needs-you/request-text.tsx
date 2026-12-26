import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { visibleText } from '../chat/gates/visible-text';

const LINE_MAX = 200;
const FILE_VERBS: Record<string, string> = { Edit: 'edit', MultiEdit: 'edit', Write: 'write', Read: 'read' };

/** The worker names a file request by its tool and path, and a command as it is. */
export function permissionAsk(text: string): string {
  const [tool = '', ...rest] = text.split(' ');
  const verb = FILE_VERBS[tool];
  return verb ? `Wants to ${verb} ${rest.join(' ')}` : `Wants to run ${text}`;
}

/**
 * One line for a row, and all of it for the tooltip when the line leaves something out. A command keeps the order it
 * was written in, as in its session, so right-to-left letters can't make it read as another one.
 */
export function askLine(ask: string, asWritten: boolean): { text: string; tooltip?: ReactNode } {
  const full = visibleText(ask);
  const line = full.replace(/\s+/g, ' ').trim();
  const text = line.length > LINE_MAX ? line.slice(0, LINE_MAX - 1) + '…' : line;
  if (text === full) return { text };
  return {
    text,
    tooltip: (
      <span className={cn('block max-h-80 overflow-auto whitespace-pre-wrap', asWritten && 'stored-order')}>
        {full}
      </span>
    ),
  };
}
