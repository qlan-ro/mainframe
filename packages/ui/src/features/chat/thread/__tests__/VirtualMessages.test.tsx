/** The legacy virtualized list, over a stubbed runtime and a stubbed react-virtuoso. */
import type { ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

type Message = { id: string; role: string; metadata?: unknown };
const f = await vi.hoisted(async () => {
  const { useSyncExternalStore } = await import('react');
  const listeners = new Set<() => void>();
  const f = {
    messages: [] as Message[],
    /** Virtuoso renders, and reports, the rows of its first pass. */
    virtualRows: null as string[] | null,
    reports: true,
    shown: vi.fn(),
    set: (messages: Message[]) => {
      f.messages = messages;
      listeners.forEach((listener) => listener());
    },
    use: <T,>(select: (messages: Message[]) => T) =>
      useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => select(f.messages),
      ),
  };
  return f;
});
vi.mock('@/lib/after-first-paint', () => ({ markFirstTranscriptShown: f.shown }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) =>
    f.use((messages) => select({ thread: { messages }, threads: { threadItems: [] } })),
  ThreadPrimitive: {
    MessageByIndex: ({ index }: { index: number }) => {
      if (index >= f.messages.length) throw new Error('message index out of bounds');
      return <i data-testid="row">{f.messages[index]!.id}</i>;
    },
  },
}));
vi.mock('react-virtuoso', async () => {
  const { useEffect } = await import('react');
  type Props = {
    data: string[];
    itemContent: (index: number, id: string) => ReactNode;
    itemsRendered: (items: { data: string }[]) => void;
  };
  return {
    Virtuoso: ({ data, itemContent, itemsRendered }: Props) => {
      const rows = (f.virtualRows ??= data);
      useEffect(() => {
        if (f.reports) itemsRendered(rows.map((id) => ({ data: id })));
      }, [rows, itemsRendered]);
      return rows.map((id, index) => <div key={id}>{itemContent(index, id)}</div>);
    },
  };
});
vi.mock('../TurnStatusRow', () => ({ TurnStatusRow: () => <i data-testid="row">status</i> }));
vi.mock('../transcript-scroll-context', () => ({
  useTranscriptScroll: () => ({ viewport: document.body, isFollowing: () => true }),
}));
vi.mock('../../runtime/chat-extras', () => ({ useChatExtrasSelector: () => 'chat' }));

import { VirtualMessages } from '../VirtualMessages';

const rows = () => screen.queryAllByTestId('row').map((node) => node.textContent);
const show = (messages: Message[]) => {
  f.messages = messages;
  return render(<VirtualMessages components={{ Message: () => null }} />);
};
const prompt = { id: 'u1', role: 'user' };
const reply = { id: 'a1', role: 'assistant' };
const queued = (id: string) => ({ id, role: 'user', metadata: { custom: { mainframe: { queued: true } } } });

beforeEach(() => {
  Object.assign(f, { virtualRows: null, reports: true });
  f.shown.mockClear();
});

it.each([
  ['under the prompt before any reply', [prompt], ['u1', 'status']],
  [
    'under the newest sent message, above queued prompts',
    [prompt, reply, queued('q1'), queued('q2')],
    ['u1', 'a1', 'status', 'q1', 'q2'],
  ],
])('places the turn status row %s', (_, messages, expected) => {
  show(messages);
  expect(rows()).toEqual(expected);
});

it.each([true, false])('tells the boot gate, and shows, only once the list has drawn its last row (%s)', (drawn) => {
  f.reports = drawn;
  show([prompt, reply]);
  expect(f.shown).toHaveBeenCalledTimes(drawn ? 1 : 0);
  expect(screen.getByTestId('chat-message-list').style.visibility).toBe(drawn ? '' : 'hidden');
});

it('ignores a stale virtual row when the runtime replaces two messages with one', () => {
  show([prompt, reply]);
  act(() => f.set([prompt]));
  expect(rows()).toEqual(['u1', 'status']);
});
