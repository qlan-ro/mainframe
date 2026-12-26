/**
 * A sub-agent that still works: a card that draws its last steps (todo #467) and asked for its earlier ones, and a
 * workflow agent's tab (R13), read from its run's directory. The steps on screen stay through every load and refresh.
 */
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MAINFRAME_META_NAMESPACE, type HistoryPageResult } from '@qlan-ro/mainframe-types';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useUiPrefs } from '@/store/ui-prefs';
import { ConversationVisibility } from '../../../runtime/conversation-visibility';
import { HistoricalAgentSteps } from '../HistoricalAgentSteps';
import { releaseSubagentHistory } from '../subagent-history-store';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => ({ subagentHistory: { page: request } }) },
}));
vi.mock('../AgentSteps', () => ({
  AgentSteps: ({ messages }: { messages: readonly TranscriptMessage[] }) => (
    <ol>
      {messages.map((message) => (
        <li key={message.id}>{`${message.id}×${message.content.length}`}</li>
      ))}
    </ol>
  ),
}));

/** Messages written as their rows are: `id×parts`. */
const parse = (rows: string) => rows.split(' ').map((row) => row.split('×') as [string, string]);
const content = (id: string, parts: string) =>
  Array.from({ length: Number(parts) }, (_, index) => ({ type: 'text' as const, text: `${id}.${index}` }));
const page = (rows: string): HistoryPageResult => ({
  hasMore: false,
  updates: parse(rows).map(([id, parts]) => ({
    sessionUpdate: 'agent_message',
    messageId: id,
    content: content(id, parts),
  })),
});
const live = (rows: string) =>
  parse(rows).map(([id, parts]) => ({
    id,
    role: id === 'agent:prompt' ? 'user' : 'assistant',
    createdAt: new Date(0),
    metadata: { custom: {} },
    content: content(id, parts),
    status: { type: 'complete', reason: 'stop' },
  })) as unknown as TranscriptMessage[];

function deferred() {
  let resolve!: (page: HistoryPageResult) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<HistoryPageResult>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}
const rows = () =>
  screen
    .queryAllByRole('listitem')
    .map((item) => item.textContent)
    .join(' ');

beforeEach(() => {
  releaseSubagentHistory('chat');
  request.mockReset();
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
});

const card = (messages: string | TranscriptMessage[], outcome: 'going' | 'done' = 'going', nativeAgentId?: string) => (
  <DaemonPortProvider port={1234}>
    <HistoricalAgentSteps
      chatId="chat"
      toolCallId="agent"
      messageId="parent"
      nativeAgentId={nativeAgentId}
      refreshOnOutcome
      livePreview
      messages={typeof messages === 'string' ? live(messages) : messages}
      outcome={outcome}
    />
  </DaemonPortProvider>
);

it('keeps the last steps on screen while the earlier ones load, and after the load fails', async () => {
  const first = deferred();
  request.mockReturnValueOnce(first.promise);
  render(card('agent:prompt×1 s3×1 s4×1'));
  expect(screen.getByRole('status')).toHaveTextContent('Loading the sub-agent’s steps…');
  expect(rows()).toBe('agent:prompt×1 s3×1 s4×1');
  await act(async () => first.reject(new Error('request failed')));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load the sub-agent’s steps');
  expect(rows()).toBe('agent:prompt×1 s3×1 s4×1');
});

it('joins streamed steps to the page by id, the fuller copy of each, and keeps them through the settle refresh', async () => {
  // The page was captured while s4 was one part long; the live row draws s3 cut down to its last steps.
  request.mockResolvedValueOnce(page('agent:start×1 s1×1 s2×1 s3×3 s4×1'));
  const view = render(card('agent:prompt×1 s3×1 s4×1 s5×1'));
  await screen.findByText('s1×1');
  expect(rows()).toBe('agent:start×1 s1×1 s2×1 s3×3 s4×1 s5×1');
  view.rerender(card('agent:prompt×1 s4×2 s5×1 s6×1'));
  expect(rows()).toBe('agent:start×1 s1×1 s2×1 s3×3 s4×2 s5×1 s6×1');
  expect(request).toHaveBeenCalledTimes(1);

  // Settled: the card learns its agent id and refreshes, and nothing leaves the screen meanwhile,
  // s5 included, which no page holds yet and the row's last steps no longer draw.
  const refresh = deferred();
  request.mockReturnValueOnce(refresh.promise);
  await act(async () => view.rerender(card('agent:prompt×1 s6×2 s7×1 s8×1', 'done', 'worker')));
  expect(request).toHaveBeenCalledTimes(2);
  const all = 'agent:start×1 s1×1 s2×1 s3×3 s4×2 s5×1 s6×2 s7×1 s8×1';
  expect(rows()).toBe(all);
  await act(async () => refresh.resolve(page('s3×3 s4×2 s5×1 s6×2 s7×1 s8×1')));
  expect(rows()).toBe(all);
});

it('shows each step of a Codex card once, whose live steps share a message its pages do not', async () => {
  const shared = (...ids: string[]) => {
    const [prompt, steps] = live('tool:agent:prompt×1 tool:agent:transcript×0');
    const presentation = { version: 1, provider: 'codex', turnId: 'child', state: 'running', finalEligible: false };
    const partSources = ids.map((sourceMessageId) => [{ sourceMessageId, sourceBlockIndex: 0, presentation }]);
    const content = ids.map((text) => ({ type: 'text' as const, text }));
    return [
      { ...prompt, role: 'user' },
      { ...steps, content, metadata: { custom: { mainframe: { partSources } } } },
    ] as unknown as TranscriptMessage[];
  };
  request.mockResolvedValueOnce({
    hasMore: false,
    updates: ['s1', 's2', 's3'].map((id) => ({
      sessionUpdate: 'agent_message',
      messageId: `message:0:top:${id}`,
      content: [{ type: 'text', text: id }],
      _meta: { [MAINFRAME_META_NAMESPACE]: { containerId: id } },
    })),
  });
  const view = render(card(shared('s2', 's3', 's4')));
  await screen.findByText('s1×1');
  expect(rows()).toBe('s1×1 s2×1 s3×1 s4×1');
  view.rerender(card(shared('s4', 's5', 's6')));
  expect(rows()).toBe('s1×1 s2×1 s3×1 s4×1 s5×1 s6×1');
});

function tab({ liveKey = 'one', agent = 'abc123', visible = true } = {}) {
  return (
    <DaemonPortProvider port={1234}>
      <ConversationVisibility.Provider value={visible}>
        <HistoricalAgentSteps
          chatId="chat"
          toolCallId="workflow-task-0"
          messageId="workflow-task"
          nativeAgentId={agent}
          workflowRunId="wf_run-1"
          liveKey={liveKey}
          messages={[]}
          outcome="going"
        />
      </ConversationVisibility.Provider>
    </DaemonPortProvider>
  );
}

it('reads a workflow agent from its run once its tab shows, and its newest page again on each live key', async () => {
  request.mockResolvedValueOnce(page('first×1')).mockResolvedValueOnce(page('second×1'));
  const view = render(tab({ visible: false }));
  const update = (props: Parameters<typeof tab>[0]) => act(async () => view.rerender(tab(props)));
  await update({ visible: false, liveKey: 'two' });
  expect(request).not.toHaveBeenCalled();
  await update({ liveKey: 'two' });
  expect(request).toHaveBeenCalledExactlyOnceWith('abc123', undefined, undefined, 'wf_run-1');
  expect(rows()).toBe('first×1');
  await update({ liveKey: 'three' });
  await update({ liveKey: 'three' });
  expect(request).toHaveBeenCalledTimes(2);
  expect(rows()).toBe('first×1 second×1');
});

it('reads a workflow agent again when its tab reopens, and keeps a retry apart from the attempt before it', async () => {
  const open = async (agent: string) => {
    const view = render(tab({ agent }));
    await act(async () => undefined);
    return view;
  };
  request.mockResolvedValueOnce(page('early×1')).mockResolvedValueOnce(page('early×1 final×1'));
  (await open('attempt1')).unmount();
  // The agent finished while the tab was closed; the snapshot's key has not moved yet.
  const reopened = await open('attempt1');
  expect(request).toHaveBeenCalledTimes(2);
  expect(rows()).toBe('early×1 final×1');
  reopened.unmount();

  const retry = deferred();
  request.mockReturnValueOnce(retry.promise);
  await open('attempt2');
  // While the retry's page loads, the earlier attempt's steps are not shown as its own.
  expect(rows()).toBe('');
  await act(async () => retry.resolve(page('attempt2-step×1')));
  expect(rows()).toBe('attempt2-step×1');
});
