/** A sub-agent's saved steps, paged from its history: what loads, what stays on screen, and who is told. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useUiPrefs } from '@/store/ui-prefs';
import { ConversationVisibility } from '../../../runtime/conversation-visibility';
import { TranscriptScrollProvider, type TranscriptScrollController } from '../../../thread/transcript-scroll-context';
import { HistoricalAgentSteps } from '../HistoricalAgentSteps';
import { historyKey, loadSubagentPage, releaseSubagentHistory } from '../subagent-history-store';
import { SUBAGENT_PAGES_KEPT } from '../subagent-window';
import { plainList } from './fixtures';
import { fakeSubagentPager } from './subagent-pager';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => ({ subagentHistory: { page: request } }) },
}));
interface StepsProps {
  messages: Array<{ id: string }>;
  after?: ReactNode;
  endsEarly?: boolean;
}
vi.mock('../AgentSteps', () => ({
  AgentSteps: ({ messages, after, endsEarly }: StepsProps) => (
    <>
      <ol data-ends-early={endsEarly}>
        {messages.map((message) => (
          <li key={message.id}>{message.id}</li>
        ))}
      </ol>
      {after}
    </>
  ),
}));

/** A page of one-part messages; with `floor`, older ones lie before it. */
const page = (ids: string[], floor?: string): HistoryPageResult => ({
  hasMore: floor !== undefined,
  ...(floor && { floorItemId: floor }),
  updates: ids.map((id) => ({
    sessionUpdate: 'agent_message',
    messageId: id,
    content: [{ type: 'text', text: id }],
  })),
});

function show(props: Partial<Parameters<typeof HistoricalAgentSteps>[0]> = {}, scroll?: TranscriptScrollController) {
  const card = (more: typeof props, visible: boolean) => (
    <ConversationVisibility.Provider value={visible}>
      <DaemonPortProvider port={1234}>
        <TranscriptScrollProvider value={scroll ?? null}>
          <div data-conversation-scroller data-testid="viewport">
            <HistoricalAgentSteps
              chatId="chat"
              toolCallId="agent"
              messageId="parent"
              messages={[]}
              outcome="done"
              {...props}
              {...more}
            />
          </div>
        </TranscriptScrollProvider>
      </DaemonPortProvider>
    </ConversationVisibility.Provider>
  );
  const view = render(card({}, true));
  return {
    unmount: view.unmount,
    update: (more: typeof props, visible = true) => act(async () => view.rerender(card(more, visible))),
  };
}
const rows = () => screen.queryAllByRole('listitem').map((item) => item.textContent);
const loadEarlier = async () => fireEvent.click(await screen.findByRole('button', { name: 'Earlier messages' }));
const KEY = historyKey('chat', 'agent');

beforeEach(() => {
  releaseSubagentHistory('chat');
  request.mockReset();
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
});

/** The sub-agent paged up until its newest pages were dropped. */
async function pagePastTheCap() {
  const pager = fakeSubagentPager(200);
  await loadSubagentPage(KEY, pager.request);
  for (let count = 0; count < SUBAGENT_PAGES_KEPT; count++) await loadSubagentPage(KEY, pager.request, 'older');
  request.mockImplementation((_agent: string, before?: string, until?: string) => pager.request(before, until));
}

it.each([
  ['a click', () => fireEvent.click(screen.getByTestId('chat-agent-later-agent'))],
  ['Page Down', () => fireEvent.keyDown(screen.getByTestId('viewport'), { key: 'PageDown' })],
])('offers the dropped newest pages below the steps, and loads them on %s only', async (_input, load) => {
  await pagePastTheCap();
  show();
  expect(screen.getByRole('list')).toHaveAttribute('data-ends-early', 'true');
  expect(rows()[0]).toBe('m40');
  // The browser's anchoring moves the scroll position down as rows land above: not the reader.
  Object.defineProperty(screen.getByTestId('viewport'), 'scrollTop', { value: 500, configurable: true });
  fireEvent.scroll(screen.getByTestId('viewport'));
  expect(request).not.toHaveBeenCalled();
  load();
  await screen.findByText('m199');
  expect(request).toHaveBeenCalledExactlyOnceWith('agent', undefined);
  expect(rows()[0]).toBe('m80');
  expect(screen.queryByTestId('chat-agent-later-agent')).toBeNull();
  expect(screen.getByRole('list')).toHaveAttribute('data-ends-early', 'false');
});

it.each([
  ['plain', 1],
  ['virtualized', 0],
] as const)(
  'tells the %s list’s scroll owner before a page’s rows commit %i times',
  async (transcriptScroller, times) => {
    useUiPrefs.setState({ transcriptScroller });
    await pagePastTheCap();
    const seen: unknown[] = [];
    show({}, { ...plainList(), beforePrepend: () => seen.push(rows()) });
    const shown = rows();
    fireEvent.click(screen.getByTestId('chat-agent-earlier-agent'));
    await screen.findByText('m0');
    // Once for the page (the loading state changes no rows), while the reader's rows were still on screen.
    expect(seen).toEqual(Array.from({ length: times }, () => shown));
  },
);

it('loads on open, pages up as the reader scrolls up, and reuses its pages on reopen', async () => {
  let resolve!: (value: HistoryPageResult) => void;
  request
    .mockReturnValueOnce(new Promise<HistoryPageResult>((done) => (resolve = done)))
    .mockResolvedValueOnce(page(['older']));
  const view = show();
  expect(screen.getByRole('status')).toHaveTextContent('Loading the sub-agent’s steps…');
  expect(request).toHaveBeenCalledWith('agent', undefined);
  await act(async () => resolve(page(['latest'], 'floor')));
  expect(rows()).toEqual(['latest']);
  fireEvent.wheel(screen.getByTestId('viewport'), { deltaY: 10 });
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.wheel(screen.getByTestId('viewport'), { deltaY: -10 });
  await screen.findByText('older');
  expect(request).toHaveBeenLastCalledWith('agent', 'floor');
  view.unmount();
  show();
  expect(rows()).toEqual(['older', 'latest']);
  expect(request).toHaveBeenCalledTimes(2);
});

it('replaces a stale transcript with a fresh newest page', async () => {
  request
    .mockResolvedValueOnce(page(['stale'], 'floor'))
    .mockResolvedValueOnce({ hasMore: false, stale: true })
    .mockResolvedValueOnce(page(['replacement']));
  show();
  await loadEarlier();
  await screen.findByText('replacement');
  expect(rows()).toEqual(['replacement']);
  expect(request.mock.calls).toEqual([
    ['agent', undefined],
    ['agent', 'floor'],
    ['agent', undefined],
  ]);
});

it('shows a retry after an error and loads content when retried', async () => {
  request.mockRejectedValueOnce(new Error('request failed')).mockResolvedValueOnce(page(['recovered']));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the sub-agent’s steps');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('recovered')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('appends resumed records, and merges the settled snapshot with its pages once the conversation shows', async () => {
  useUiPrefs.setState({ transcriptScroller: 'plain' });
  request
    .mockResolvedValueOnce(page(['last-saved'], 'floor'))
    .mockResolvedValueOnce(page(['older']))
    .mockResolvedValueOnce(page(['live']));
  const messages = [
    { id: 'live', role: 'assistant', createdAt: new Date(0), metadata: { custom: {} }, content: [] },
  ] as unknown as Parameters<typeof HistoricalAgentSteps>[0]['messages'];
  const { update, unmount } = show({
    nativeAgentId: 'worker',
    refreshOnOutcome: true,
    liveResume: true,
    outcome: 'going',
  });
  await loadEarlier();
  await screen.findByText('older');

  await update({ messages });
  expect(rows()).toEqual(['older', 'last-saved', 'live']);
  const row = screen.getByText('live');
  await update({ messages }, false);
  await update({ messages, outcome: 'done' }, false);
  expect(request).toHaveBeenCalledTimes(2);
  await update({ messages, outcome: 'done' });
  expect(request).toHaveBeenCalledTimes(3);
  expect(rows()).toEqual(['older', 'last-saved', 'live']);
  expect(screen.getByText('live')).toBe(row);
  unmount();
  await act(async () => {});
  expect(request).toHaveBeenCalledTimes(3);
});

it('fills a stale settle gap after the sidechain grows', async () => {
  request
    .mockResolvedValueOnce({ ...page(['removed'], 'removed'), hasMore: false })
    .mockResolvedValueOnce(page(['saved'], 'saved'))
    .mockResolvedValueOnce({ stale: true, hasMore: false })
    .mockResolvedValueOnce(page(['saved', 'growth'], 'saved'))
    .mockResolvedValueOnce(page(['gap-3'], 'gap-3'))
    .mockResolvedValueOnce(page(['gap-2'], 'gap-2'))
    .mockResolvedValueOnce(page(['gap-1'], 'gap-1'))
    .mockResolvedValueOnce({ ...page(['removed'], 'removed'), hasMore: false });
  await loadSubagentPage(KEY, request);
  await loadSubagentPage(KEY, request, 'open', true, true);
  await loadSubagentPage(KEY, request, 'open', true, true);
  show();
  const loadTwice = (direction: 'newer' | 'older') =>
    act(async () => {
      for (let count = 0; count < 2; count++) await loadSubagentPage(KEY, request, direction);
    });
  await loadTwice('newer');
  expect(rows()).toEqual(['gap-2', 'gap-3', 'saved', 'growth']);
  await loadTwice('older');
  expect(rows()).toEqual(['removed', 'gap-1', 'gap-2']);
});
