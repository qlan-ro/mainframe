import type { MouseEvent } from 'react';
import type { Terminal } from '@xterm/xterm';
import { useAppendQuoteSegment } from '@/features/chat/composer/segments/use-append-quote-segment';
import { outputSource } from '@/features/chat/thread/quote-source';
import { useOpenNewThreadDraft } from '@/features/sessions/new-thread/use-open-new-thread-draft';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { cache } from './terminal-cache-lifecycle';

/** The terminal drawn inside an element. */
export function terminalIn(content: Element | null): Terminal | undefined {
  return [...cache.values()].find(({ wrapper }) => content?.contains(wrapper))?.term;
}

/** What the program wrote as one line, also when the terminal broke it over several rows. */
function lineAt(term: Terminal, row: number): string {
  const { active } = term.buffer;
  let first = row;
  while (first > 0 && active.getLine(first)?.isWrapped) first--;
  let text = active.getLine(first)?.translateToString() ?? '';
  for (let next = first + 1; active.getLine(next)?.isWrapped; next++) text += active.getLine(next)!.translateToString();
  return text.trimEnd();
}

function lastWrittenLine(term: Terminal): string {
  for (let row = term.buffer.active.length - 1; row >= 0; row--) {
    const text = lineAt(term, row);
    if (text) return text;
  }
  return '';
}

/** Comments on output: the selection, the pressed line or, from the keyboard, the last line. */
export function useTerminalComment(source: string) {
  const append = useAppendQuoteSegment();
  const add = (text: string) => {
    if (text.trim()) append(text, outputSource(source));
    return !!text.trim();
  };
  return {
    hint: 'Comment on a line or on the selection',
    pick(event: MouseEvent<HTMLElement>, content: HTMLElement): boolean {
      const term = terminalIn(content);
      const row = (event.target as Element).closest('.xterm-rows > div');
      if (!term || !row?.parentElement) return false;
      return add(lineAt(term, term.buffer.active.viewportY + [...row.parentElement.children].indexOf(row)));
    },
    now(content: HTMLElement, byKeyboard: boolean): boolean {
      const term = terminalIn(content);
      if (!term) return false;
      const selected = term.getSelection();
      if (!selected.trim() && !byKeyboard) return false;
      term.clearSelection();
      return add(selected.trim() ? selected : lastWrittenLine(term));
    },
  };
}

/** Starts a session with some output in its message. */
export function useSessionFromOutput(source: string) {
  const open = useOpenNewThreadDraft();
  const { projectId } = useActiveIdentity();
  return {
    off: projectId ? undefined : 'Choose a project first',
    start(text: string) {
      if (projectId) void open({ projectId, prefill: `${outputSource(source)}\n${text}` });
    },
  };
}
