import { ConversationVisibility } from '../../../runtime/conversation-visibility';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useUiPrefs } from '@/store/ui-prefs';
import { TranscriptScrollProvider, type TranscriptScrollController } from '../../../thread/transcript-scroll-context';
import { HistoricalAgentSteps } from '../HistoricalAgentSteps';
import { historyKey, loadSubagentPage, releaseSubagentHistory } from '../subagent-history-store';
import { SUBAGENT_PAGES_KEPT } from '../subagent-window';
import { fakeSubagentPager } from './subagent-pager';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => ({ subagentHistory: { page: request } }) },
}));
vi.mock('../AgentSteps', () => ({
  AgentSteps: ({
    messages,
    after,
    endsEarly,
  }: {
    messages: Array<{ id: string }>;
    after?: ReactNode;
    endsEarly?: boolean;
  }) => (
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

function page(id: string, hasMore = false): HistoryPageResult {
  return {
    hasMore,
    ...(hasMore && { floorItemId: 'page-floor' }),
    updates: [
      {
        sessionUpdate: 'agent_message',
        messageId: id,
        content: [{ type: 'text', text: id }],
      },
    ],
  };
}

function show(scroll: TranscriptScrollController | null = null) {
  return render(
    <DaemonPortProvider port={1234}>
      <TranscriptScrollProvider value={scroll}>
        <div data-conversation-scroller>
          <HistoricalAgentSteps chatId="chat" toolCallId="agent" messageId="parent" messages={[]} outcome="done" />
        </div>
      </TranscriptScrollProvider>
    </DaemonPortProvider>,
  );
}

beforeEach(() => {
  releaseSubagentHistory('chat');
  request.mockReset();
});
afterEach(() => useUiPrefs.setState({ plainTranscript: false }));

const rows = () => screen.queryAllByRole('listitem').map((item) => item.textContent);

/** The sub-agent paged up until its newest pages were dropped. */
async function pagedPastTheCap(pager: ReturnType<typeof fakeSubagentPager>) {
  const key = historyKey('chat', 'agent');
  await loadSubagentPage(key, pager.request);
  for (let page = 0; page < SUBAGENT_PAGES_KEPT; page++) await loadSubagentPage(key, pager.request, 'older');
  request.mockImplementation((_agent: string, before?: string, until?: string) => pager.request(before, until));
}

it('offers the dropped newest pages below the steps and loads them back', async () => {
  await pagedPastTheCap(fakeSubagentPager(200));
  show();
  expect(screen.getByRole('list')).toHaveAttribute('data-ends-early', 'true');
  expect(rows()[0]).toBe('m40');
  fireEvent.click(screen.getByTestId('chat-agent-later-agent'));
  await screen.findByText('m199');
  expect(request).toHaveBeenLastCalledWith('agent', undefined);
  expect(rows()[0]).toBe('m80');
  expect(screen.queryByTestId('chat-agent-later-agent')).toBeNull();
  expect(screen.getByRole('list')).toHaveAttribute('data-ends-early', 'false');
});

it('loads a page on the reader own input only, never on a scroll a landing page caused', async () => {
  await pagedPastTheCap(fakeSubagentPager(200));
  const view = show();
  const viewport = view.container.querySelector('[data-conversation-scroller]')!;
  request.mockClear();
  // The browser's anchoring moves the scroll position down as rows land above: not the reader.
  Object.defineProperty(viewport, 'scrollTop', { value: 500, configurable: true });
  fireEvent.scroll(viewport);
  expect(request).not.toHaveBeenCalled();
  fireEvent.keyDown(viewport, { key: 'PageDown' });
  await screen.findByText('m199');
  expect(request).toHaveBeenCalledTimes(1);
});

it('tells the plain list scroll owner before the rows of a page commit', async () => {
  useUiPrefs.setState({ plainTranscript: true });
  await pagedPastTheCap(fakeSubagentPager(200));
  const seen: Array<Array<string | null>> = [];
  const beforePrepend = vi.fn(() => seen.push(rows()));
  show({
    owned: true,
    beforePrepend,
    viewportElement: { current: null },
    isFollowing: () => false,
    beginInteraction: () => () => undefined,
  });
  const shown = rows();
  fireEvent.click(screen.getByTestId('chat-agent-earlier-agent'));
  await screen.findByText('m0');
  // Once, for the page (the loading state changes no rows), while the reader's rows were still on screen.
  expect(beforePrepend).toHaveBeenCalledTimes(1);
  expect(seen[seen.length - 1]).toEqual(shown);
});

it('leaves the scroll position alone on the other list', async () => {
  await pagedPastTheCap(fakeSubagentPager(200));
  const beforePrepend = vi.fn();
  show({
    owned: true,
    beforePrepend,
    viewportElement: { current: null },
    isFollowing: () => false,
    beginInteraction: () => () => undefined,
  });
  fireEvent.click(screen.getByTestId('chat-agent-earlier-agent'));
  await screen.findByText('m0');
  expect(beforePrepend).not.toHaveBeenCalled();
});

it('loads on open and reuses the same page on reopen', async () => {
  let resolvePage!: (value: HistoryPageResult) => void;
  request.mockReturnValue(
    new Promise<HistoryPageResult>((resolve) => {
      resolvePage = resolve;
    }),
  );
  const view = show();
  expect(screen.getByRole('status')).toHaveTextContent('Loading sub-agent history…');
  expect(request).toHaveBeenCalledWith('agent', undefined);
  await act(async () => resolvePage(page('latest-step')));
  expect(screen.getByText('latest-step')).toBeVisible();
  view.unmount();
  show();
  expect(screen.getByText('latest-step')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
});

it('prepends an older page when the user scrolls up', async () => {
  request.mockResolvedValueOnce(page('latest-step', true)).mockResolvedValueOnce(page('older-step'));
  const view = show();
  await screen.findByText('latest-step');
  const viewport = view.container.querySelector('[data-conversation-scroller]')!;
  fireEvent.wheel(viewport, { deltaY: 10 });
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.wheel(viewport, { deltaY: -10 });
  await screen.findByText('older-step');
  expect(request).toHaveBeenLastCalledWith('agent', 'page-floor');
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['older-step', 'latest-step']);
});

it('replaces a stale transcript with a fresh newest page', async () => {
  request
    .mockResolvedValueOnce(page('stale-step', true))
    .mockResolvedValueOnce({ hasMore: false, stale: true })
    .mockResolvedValueOnce(page('replacement-step'));
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Earlier messages' }));
  expect(await screen.findByText('replacement-step')).toBeVisible();
  expect(screen.queryByText('stale-step')).toBeNull();
  expect(request.mock.calls).toEqual([
    ['agent', undefined],
    ['agent', 'page-floor'],
    ['agent', undefined],
  ]);
});

it('shows a retry after an error and loads content when retried', async () => {
  request.mockRejectedValueOnce(new Error('request failed')).mockResolvedValueOnce(page('recovered-step'));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load sub-agent history.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('recovered-step')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('appends resumed records and merges the settled snapshot with the loaded pages', async () => {
  useUiPrefs.setState({ plainTranscript: true });
  request
    .mockResolvedValueOnce(page('last-saved', true))
    .mockResolvedValueOnce(page('older'))
    .mockResolvedValueOnce(page('live-record'));
  const live = {
    id: 'live-record',
    role: 'assistant',
    createdAt: new Date(0),
    metadata: { custom: {} },
    content: [],
    status: { type: 'complete', reason: 'stop' },
  } as const;
  const card = (messages: readonly (typeof live)[], outcome: 'going' | 'done') => (
    <DaemonPortProvider port={1234}>
      <HistoricalAgentSteps
        chatId="chat"
        toolCallId="agent"
        messageId="parent"
        nativeAgentId="worker"
        refreshOnOutcome
        liveResume
        messages={messages}
        outcome={outcome}
      />
    </DaemonPortProvider>
  );
  const view = render(card([], 'going'));
  fireEvent.click(await screen.findByRole('button', { name: 'Earlier messages' }));
  await screen.findByText('older');

  view.rerender(card([live], 'going'));
  expect(rows()).toEqual(['older', 'last-saved', 'live-record']);
  expect(request).toHaveBeenCalledTimes(2);

  const row = screen.getByText('live-record');
  await act(async () => view.rerender(card([live], 'done')));
  expect(rows()).toEqual(['older', 'last-saved', 'live-record']);
  expect(screen.getByText('live-record')).toBe(row);
  expect(request).toHaveBeenCalledTimes(3);
  view.unmount();
  await act(async () => {});
  expect(request).toHaveBeenCalledTimes(3);
});

it('fills a stale settle gap after the sidechain grows', async () => {
  const key = historyKey('chat', 'agent');
  request
    .mockResolvedValueOnce({ ...page('removed'), floorItemId: 'removed' })
    .mockResolvedValueOnce({ ...page('saved', true), floorItemId: 'saved' })
    .mockResolvedValueOnce({ stale: true, hasMore: false })
    .mockResolvedValueOnce({
      hasMore: true,
      floorItemId: 'saved',
      updates: [...page('saved').updates!, ...page('growth').updates!],
    })
    .mockResolvedValueOnce({ ...page('gap-3', true), floorItemId: 'gap-3' })
    .mockResolvedValueOnce({ ...page('gap-2', true), floorItemId: 'gap-2' })
    .mockResolvedValueOnce({ ...page('gap-1', true), floorItemId: 'gap-1' })
    .mockResolvedValueOnce({ ...page('removed'), floorItemId: 'removed' });
  await loadSubagentPage(key, request);
  await loadSubagentPage(key, request, 'open', true, true);
  await loadSubagentPage(key, request, 'open', true, true);
  show();
  await act(async () => {
    for (let i = 0; i < 2; i++) await loadSubagentPage(key, request, 'newer');
  });
  expect(rows()).toEqual(['gap-2', 'gap-3', 'saved', 'growth']);
  await act(async () => {
    for (let i = 0; i < 2; i++) await loadSubagentPage(key, request, 'older');
  });
  expect(rows()).toEqual(['removed', 'gap-1', 'gap-2']);
});

it('defers settle refresh until the conversation is visible', async () => {
  useUiPrefs.setState({ plainTranscript: true });
  request.mockResolvedValueOnce(page('running')).mockResolvedValueOnce(page('saved'));
  const card = (visible: boolean, outcome: 'going' | 'done') => (
    <ConversationVisibility.Provider value={visible}>
      <DaemonPortProvider port={1234}>
        <HistoricalAgentSteps
          chatId="chat"
          toolCallId="agent"
          messageId="parent"
          messages={[]}
          outcome={outcome}
          refreshOnOutcome
          liveResume
        />
      </DaemonPortProvider>
    </ConversationVisibility.Provider>
  );
  const view = render(card(true, 'going'));
  await screen.findByText('running');
  view.rerender(card(false, 'going'));
  await act(async () => view.rerender(card(false, 'done')));
  expect(request).toHaveBeenCalledTimes(1);
  view.rerender(card(true, 'done'));
  await screen.findByText('saved');
  expect(request).toHaveBeenCalledTimes(2);
});

it('reads a workflow agent from its run, and its newest page again on each live key, keeping what it holds', async () => {
  request.mockResolvedValueOnce(page('first')).mockResolvedValueOnce(page('second'));
  const steps = (liveKey: string) => (
    <DaemonPortProvider port={1234}>
      <HistoricalAgentSteps
        chatId="chat"
        toolCallId="workflow-task-0"
        messageId="workflow-task"
        nativeAgentId="abc123"
        workflowRunId="wf_run-1"
        liveKey={liveKey}
        messages={[]}
        outcome="going"
      />
    </DaemonPortProvider>
  );
  const view = render(steps('one'));
  await act(async () => undefined);
  expect(request).toHaveBeenCalledWith('abc123', undefined, undefined, 'wf_run-1');
  expect(rows()).toEqual(['first']);
  view.rerender(steps('two'));
  await act(async () => undefined);
  expect(request).toHaveBeenCalledTimes(2);
  expect(rows()).toEqual(['first', 'second']);
  view.rerender(steps('two'));
  await act(async () => undefined);
  expect(request).toHaveBeenCalledTimes(2);
});
