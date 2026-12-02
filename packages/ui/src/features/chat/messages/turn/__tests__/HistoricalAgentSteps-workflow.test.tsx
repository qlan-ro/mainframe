/**
 * A workflow agent's steps in its Agent tab (R13): read from its run's directory, again on each
 * live key, again on every reopen, cached per native run and agent id, and never while hidden.
 */
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { ConversationVisibility } from '../../../runtime/conversation-visibility';
import { HistoricalAgentSteps } from '../HistoricalAgentSteps';
import { releaseSubagentHistory } from '../subagent-history-store';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => ({ subagentHistory: { page: request } }) },
}));
vi.mock('../AgentSteps', () => ({
  AgentSteps: ({ messages }: { messages: Array<{ id: string }> }) => (
    <ol>
      {messages.map((message) => (
        <li key={message.id}>{message.id}</li>
      ))}
    </ol>
  ),
}));

function page(...ids: string[]): HistoryPageResult {
  return {
    hasMore: false,
    updates: ids.map((id) => ({
      sessionUpdate: 'agent_message' as const,
      messageId: id,
      content: [{ type: 'text' as const, text: id }],
    })),
  };
}

const rows = () => screen.queryAllByRole('listitem').map((item) => item.textContent);

function steps({ liveKey = 'one', agent = 'abc123', visible = true } = {}) {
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

beforeEach(() => {
  releaseSubagentHistory('chat');
  request.mockReset();
});

it('reads a workflow agent from its run, and its newest page again on each live key, keeping what it holds', async () => {
  request.mockResolvedValueOnce(page('first')).mockResolvedValueOnce(page('second'));
  const view = render(steps({ liveKey: 'one' }));
  await act(async () => undefined);
  expect(request).toHaveBeenCalledWith('abc123', undefined, undefined, 'wf_run-1');
  expect(rows()).toEqual(['first']);
  view.rerender(steps({ liveKey: 'two' }));
  await act(async () => undefined);
  expect(request).toHaveBeenCalledTimes(2);
  expect(rows()).toEqual(['first', 'second']);
  view.rerender(steps({ liveKey: 'two' }));
  await act(async () => undefined);
  expect(request).toHaveBeenCalledTimes(2);
});

it('reads the newest page again when its tab reopens, so steps from before the close do not stand', async () => {
  request.mockResolvedValueOnce(page('early')).mockResolvedValueOnce(page('early', 'final'));
  const first = render(steps());
  await act(async () => undefined);
  expect(rows()).toEqual(['early']);
  first.unmount();

  // The agent finished while the tab was closed; the snapshot's key has not moved yet.
  render(steps());
  await act(async () => undefined);
  expect(request).toHaveBeenCalledTimes(2);
  expect(rows()).toEqual(['early', 'final']);
});

it('keeps a retried agent at the same index apart from the attempt before it', async () => {
  request.mockImplementation(async (agent: string) => page(`${agent}-step`));
  const first = render(steps({ agent: 'attempt1' }));
  await act(async () => undefined);
  expect(rows()).toEqual(['attempt1-step']);
  first.unmount();

  let resolve: (page: HistoryPageResult) => void = () => undefined;
  request.mockImplementation(() => new Promise<HistoryPageResult>((done) => (resolve = done)));
  render(steps({ agent: 'attempt2' }));
  await act(async () => undefined);
  // While the retry's page loads, the earlier attempt's steps are not shown as its own.
  expect(rows()).toEqual([]);
  await act(async () => resolve(page('attempt2-step')));
  expect(rows()).toEqual(['attempt2-step']);
});

it('reads nothing while its tab is hidden, and reads once it shows', async () => {
  request.mockResolvedValue(page('first'));
  const view = render(steps({ visible: false }));
  await act(async () => undefined);
  view.rerender(steps({ visible: false, liveKey: 'two' }));
  await act(async () => undefined);
  expect(request).not.toHaveBeenCalled();
  view.rerender(steps({ visible: true, liveKey: 'two' }));
  await act(async () => undefined);
  expect(request).toHaveBeenCalledTimes(1);
  expect(rows()).toEqual(['first']);
});
