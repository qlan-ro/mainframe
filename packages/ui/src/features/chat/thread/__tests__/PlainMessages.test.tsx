// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import { MessageScroller } from '@shadcn/react/message-scroller';
import { FIRST_ROWS } from '../use-tail-first-rows';
import { TranscriptScrollProvider } from '../transcript-scroll-context';

vi.mock('../TimeMarker', () => ({ TimeMarker: ({ index }: { index: number }) => <i data-time-marker={index} /> }));
vi.mock('../TurnStatusRow', () => ({ TurnStatusRow: () => <b data-testid="status-row" /> }));
vi.mock('../VirtualMessages', () => ({ VirtualMessages: () => <div data-testid="virtual-list" /> }));
vi.mock('@/lib/after-first-paint', () => ({ markFirstTranscriptShown: vi.fn() }));
/** The messages a folded turn draws nothing for (`use-folded-away-rows.ts`), set per test. */
const foldedAway = vi.hoisted(() => ({ ids: new Set<string>() }));
vi.mock('../use-folded-away-rows', () => ({ useFoldedAwayRows: () => foldedAway.ids }));

import { PlainMessages } from '../PlainMessages';
import { TranscriptList } from '../TranscriptList';
import { markFirstTranscriptShown } from '@/lib/after-first-paint';

const Row = () => (
  <MessagePrimitive.Root data-testid="row">
    <MessagePrimitive.Parts />
  </MessagePrimitive.Root>
);
const components = { UserMessage: Row, AssistantMessage: Row, SystemMessage: Row };

const make = (count: number): ThreadMessageLike[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `text ${i}`,
  }));

function Harness({
  messages,
  children,
  isRunning = false,
}: {
  messages: ThreadMessageLike[];
  children: ReactNode;
  isRunning?: boolean;
}) {
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (message) => message,
    isRunning,
    onNew: async () => {},
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root>{children}</ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

const controller = {
  owned: true,
  viewportElement: { current: null },
  isFollowing: () => true,
  beginInteraction: () => () => undefined,
};

beforeEach(() => {
  vi.mocked(markFirstTranscriptShown).mockClear();
  foldedAway.ids = new Set();
});

describe('PlainMessages', () => {
  it('draws every row of a short window, in order, with its index from the list', () => {
    render(
      <Harness messages={make(4)}>
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(screen.getAllByTestId('row').map((row) => row.textContent)).toEqual([
      'text 0',
      'text 1',
      'text 2',
      'text 3',
    ]);
    expect([...document.querySelectorAll('[data-time-marker]')].map((m) => m.getAttribute('data-time-marker'))).toEqual(
      ['0', '1', '2', '3'],
    );
    const list = screen.getByTestId('chat-message-list');
    expect(list).toHaveAttribute('data-loaded-count', '4');
    expect(list).toHaveAttribute('data-loaded-user-count', '2');
    expect(list).toHaveAttribute('data-virtualized', 'false');
    expect(markFirstTranscriptShown).toHaveBeenCalledTimes(1);
  });

  it('keeps the existing shadcn item elements and their turn anchors when history lands above them', () => {
    const messages = make(12);
    const tree = (shown: ThreadMessageLike[]) => (
      <Harness messages={shown}>
        <MessageScroller.Provider autoScroll>
          <MessageScroller.Root>
            <MessageScroller.Viewport>
              <TranscriptScrollProvider value={{ ...controller, shadcn: true }}>
                <PlainMessages components={components} />
              </TranscriptScrollProvider>
            </MessageScroller.Viewport>
          </MessageScroller.Root>
        </MessageScroller.Provider>
      </Harness>
    );
    const view = render(tree(messages.slice(4)));
    const list = screen.getByTestId('chat-message-list');
    const original = list.querySelector(':scope > [data-message-id="m4"]');
    expect(original).toHaveAttribute('data-scroll-anchor', 'true');
    view.rerender(tree(messages));
    expect(list.firstElementChild).toHaveAttribute('data-message-id', 'm0');
    expect(list.querySelector(':scope > [data-message-id="m4"]')).toBe(original);
    expect(list.querySelector(':scope > [data-message-id="m5"]')).toHaveAttribute('data-scroll-anchor', 'false');
  });

  it('mounts only the newest rows of a long window at the first commit', () => {
    render(
      <Harness messages={make(40)}>
        <PlainMessages components={components} />
      </Harness>,
    );
    const rows = screen.getAllByTestId('row');
    expect(rows).toHaveLength(FIRST_ROWS);
    expect(rows[rows.length - 1]).toHaveTextContent('text 39');
    expect(screen.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', '40');
  });

  it('marks rows still to mount above the newest ones (the boot cover reads it), and clears the mark once all are in', async () => {
    render(
      <Harness messages={make(40)}>
        <PlainMessages components={components} />
      </Harness>,
    );
    const list = screen.getByTestId('chat-message-list');
    expect(list).toHaveAttribute('data-rows-pending', '');
    await waitFor(() => expect(screen.getAllByTestId('row')).toHaveLength(40));
    expect(list).not.toHaveAttribute('data-rows-pending');
    expect(list).not.toHaveAttribute('data-rows-empty');
  });

  it('says it draws nothing when every loaded message is folded away (a defensive state the app cannot reach)', () => {
    // Built by hand: the folded set is mocked to hold every message. In the app a folded turn still draws its prompt
    // and its work row.
    foldedAway.ids = new Set(['m0', 'm1']);
    render(
      <Harness messages={make(2)}>
        <PlainMessages components={components} />
      </Harness>,
    );
    const list = screen.getByTestId('chat-message-list');
    expect(screen.queryAllByTestId('row')).toHaveLength(0);
    expect(list).toHaveAttribute('data-rows-empty', '');
    expect(list).toHaveAttribute('data-loaded-count', '2');
  });
});

describe('a folded turn’s messages that draw nothing', () => {
  it('get no row, while the loaded count still counts them', () => {
    foldedAway.ids = new Set(['m1', 'm2']);
    render(
      <Harness messages={make(4)}>
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(screen.getAllByTestId('row').map((row) => row.textContent)).toEqual(['text 0', 'text 3']);
    expect(screen.getByTestId('chat-message-list')).toHaveAttribute('data-loaded-count', '4');
  });

  it('get no row when the newest message is one of them: nothing hangs under it', () => {
    foldedAway.ids = new Set(['m2', 'm3']);
    render(
      <Harness messages={make(4)}>
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(screen.getAllByTestId('row').map((row) => row.textContent)).toEqual(['text 0', 'text 1']);
  });
});

describe('a sent message', () => {
  const pending: ThreadMessageLike = { id: 'local:c1', role: 'user', content: 'sent' };

  it('keeps the row of the pending bubble it replaces: no row leaves the tail', () => {
    const { rerender } = render(
      <Harness messages={[...make(2), pending]}>
        <PlainMessages components={components} />
      </Harness>,
    );
    const last = (back = 1) => {
      const rows = screen.getAllByTestId('row');
      return rows[rows.length - back]!;
    };
    const bubble = last();
    expect(bubble).toHaveTextContent('sent');
    rerender(
      <Harness messages={[...make(2), { ...pending, id: 'confirmed-1' }]}>
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(screen.getAllByTestId('row')).toHaveLength(3);
    expect(last()).toBe(bubble);
    // The reply that follows is a row of its own, and the sent message stays where it is.
    rerender(
      <Harness
        messages={[...make(2), { ...pending, id: 'confirmed-1' }, { id: 'a9', role: 'assistant', content: 'reply' }]}
      >
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(last(2)).toBe(bubble);
    expect(last()).toHaveTextContent('reply');
  });
});

describe('the stand-in for the coming reply', () => {
  it('keeps its row when the sent message is confirmed, though its own id changes with it', () => {
    const sent = (id: string): ThreadMessageLike[] => [...make(2), { id, role: 'user', content: 'sent' }];
    const { rerender } = render(
      <Harness messages={sent('local:1')} isRunning>
        <PlainMessages components={components} />
      </Harness>,
    );
    const standIn = () => screen.getAllByTestId('row')[3]!;
    const before = standIn();
    const id = before.getAttribute('data-message-id');
    rerender(
      <Harness messages={sent('confirmed-1')} isRunning>
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(screen.getAllByTestId('row')).toHaveLength(4);
    expect(standIn().getAttribute('data-message-id')).not.toBe(id);
    expect(standIn()).toBe(before);
  });
});

describe('the turn status row', () => {
  it('is not drawn while the thread runs: a row under the newest message is rebuilt on every append', () => {
    const { rerender } = render(
      <Harness messages={make(2)} isRunning>
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(screen.queryByTestId('status-row')).toBeNull();
    rerender(
      <Harness messages={make(4)} isRunning>
        <PlainMessages components={components} />
      </Harness>,
    );
    expect(screen.getAllByTestId('row')).toHaveLength(4);
    expect(screen.queryByTestId('status-row')).toBeNull();
  });
});

describe('TranscriptList', () => {
  it('draws plain rows under the scroll owner and today’s virtualized list otherwise', () => {
    const { unmount } = render(
      <Harness messages={make(2)}>
        <TranscriptScrollProvider value={controller}>
          <TranscriptList components={components} />
        </TranscriptScrollProvider>
      </Harness>,
    );
    expect(screen.queryByTestId('virtual-list')).toBeNull();
    expect(screen.getByTestId('chat-message-list')).toBeInTheDocument();
    unmount();
    render(
      <Harness messages={make(2)}>
        <TranscriptList components={components} />
      </Harness>,
    );
    expect(screen.getByTestId('virtual-list')).toBeInTheDocument();
  });
});
