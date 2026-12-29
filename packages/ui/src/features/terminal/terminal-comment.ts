import type { MouseEvent } from 'react';
import type { Terminal } from '@xterm/xterm';
import { pickTarget, type Picked } from '@/features/chat/composer/draft-content/PickedNote';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { outputSource } from '@/features/chat/thread/quote-source';
import { useOpenNewThreadDraft } from '@/features/sessions/new-thread/use-open-new-thread-draft';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { cache } from './terminal-cache-lifecycle';
import { openOutputNote } from './output-note';

/** The terminal drawn inside an element. */
export function terminalIn(content: Element | null): { id: string; term: Terminal } | undefined {
  for (const [id, { wrapper, term }] of cache) if (content?.contains(wrapper)) return { id, term };
  return undefined;
}

/** The rows of what the program wrote as one line, which the terminal may have broken. */
function rowsOfLine({ buffer: { active } }: Terminal, row: number): [number, number] {
  let [first, last] = [row, row];
  while (first > 0 && active.getLine(first)?.isWrapped) first--;
  while (active.getLine(last + 1)?.isWrapped) last++;
  return [first, last];
}

function lastWrittenRow({ buffer: { active } }: Terminal): number {
  for (let row = active.length - 1; row > 0; row--) if (active.getLine(row)?.translateToString(true)) return row;
  return 0;
}

/** The selected output, waiting for its note. */
export function useOutputPick(source: string): (text: string) => Omit<Picked, 'at'> {
  const thread = useActiveThreadId();
  return (text) => {
    const count = text.trimEnd().split('\n').length;
    return {
      item: { kind: 'quote', quote: text, source: outputSource(source), note: '' },
      place: `${count} ${count === 1 ? 'line' : 'lines'} of output`,
      target: pickTarget(thread),
    };
  };
}

/** Comments on output: the selection, the pressed line or, from the keyboard, the last line. */
export function useTerminalComment(source: string) {
  const pickOf = useOutputPick(source);
  function onSelection({ id, term }: { id: string; term: Terminal }): boolean {
    const text = term.getSelection();
    if (text.trim()) openOutputNote(id, pickOf(text));
    else term.clearSelection();
    return !!text.trim();
  }
  return {
    hint: 'Comment on a line or on the selection',
    pick(event: MouseEvent<HTMLElement>, content: HTMLElement): boolean {
      const found = terminalIn(content);
      const row = (event.target as Element).closest('.xterm-rows > div');
      if (!found || !row?.parentElement) return false;
      const { term } = found;
      const index = [...row.parentElement.children].indexOf(row);
      term.selectLines(...rowsOfLine(term, term.buffer.active.viewportY + index));
      return onSelection(found);
    },
    now(content: HTMLElement, byKeyboard: boolean): boolean {
      const found = terminalIn(content);
      if (!found) return false;
      const { term } = found;
      if (!term.getSelection().trim()) {
        if (!byKeyboard) return false;
        const [first, last] = rowsOfLine(term, lastWrittenRow(term));
        term.scrollToLine(first);
        term.selectLines(first, last);
      }
      return onSelection(found);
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
