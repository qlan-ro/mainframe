/**
 * A running card whose row draws its last steps (todo #467) asked for its
 * earlier ones: the steps on screen stay through the load, a failed load and
 * the refresh when it settles, on the default list too, and the steps it
 * streams after a page landed join that page by id.
 */
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useUiPrefs } from '@/store/ui-prefs';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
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

/** A page of sub-agent messages: `[id, parts]` each. */
function page(...messages: Array<[string, number]>): HistoryPageResult {
  return {
    hasMore: false,
    updates: messages.map(([id, parts]) => ({
      sessionUpdate: 'agent_message' as const,
      messageId: id,
      content: Array.from({ length: parts }, (_, index) => ({ type: 'text' as const, text: `${id}.${index}` })),
    })),
  };
}

function message(id: string, parts = 1, role: 'assistant' | 'user' = 'assistant'): TranscriptMessage {
  return {
    id,
    role,
    createdAt: new Date(0),
    metadata: { custom: {} },
    content: Array.from({ length: parts }, (_, index) => ({ type: 'text', text: `${id}.${index}` })),
    status: { type: 'complete', reason: 'stop' },
  } as unknown as TranscriptMessage;
}

function deferred() {
  let resolve!: (page: HistoryPageResult) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<HistoryPageResult>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const card = (messages: readonly TranscriptMessage[], outcome: 'going' | 'done', nativeAgentId?: string) => (
  <DaemonPortProvider port={1234}>
    <HistoricalAgentSteps
      chatId="chat"
      toolCallId="agent"
      messageId="parent"
      nativeAgentId={nativeAgentId}
      refreshOnOutcome
      livePreview
      messages={messages}
      outcome={outcome}
    />
  </DaemonPortProvider>
);

const rows = () => screen.queryAllByRole('listitem').map((item) => item.textContent);
const PREVIEW = [message('agent:prompt', 1, 'user'), message('s3'), message('s4'), message('s5')];

beforeEach(() => {
  releaseSubagentHistory('chat');
  request.mockReset();
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
});

it('keeps the last steps on screen while the earlier ones load, and after the load fails', async () => {
  const first = deferred();
  request.mockReturnValueOnce(first.promise);
  render(card(PREVIEW, 'going'));

  expect(screen.getByRole('status')).toHaveTextContent('Loading sub-agent history…');
  expect(rows()).toEqual(['agent:prompt×1', 's3×1', 's4×1', 's5×1']);

  await act(async () => first.reject(new Error('request failed')));
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load sub-agent history.');
  expect(rows()).toEqual(['agent:prompt×1', 's3×1', 's4×1', 's5×1']);
});

it('joins steps streamed after the page by id, and keeps them through the settle refresh', async () => {
  // The page was captured while s4 was one part long; the live copy has streamed on.
  request.mockResolvedValueOnce(page(['agent:start', 1], ['s1', 1], ['s2', 1], ['s3', 1], ['s4', 1]));
  const view = render(card(PREVIEW, 'going'));
  await screen.findByText('s1×1');
  expect(rows()).toEqual(['agent:start×1', 's1×1', 's2×1', 's3×1', 's4×1', 's5×1']);

  view.rerender(card([message('agent:prompt', 1, 'user'), message('s4', 2), message('s5'), message('s6')], 'going'));
  expect(rows()).toEqual(['agent:start×1', 's1×1', 's2×1', 's3×1', 's4×2', 's5×1', 's6×1']);
  expect(request).toHaveBeenCalledTimes(1);

  // Settled: the card learns its agent id and refreshes, and nothing leaves the screen meanwhile,
  // s5 included, which no page holds yet and the row's last steps no longer draw.
  const refresh = deferred();
  request.mockReturnValueOnce(refresh.promise);
  const settled = [message('agent:prompt', 1, 'user'), message('s6', 2), message('s7'), message('s8')];
  await act(async () => view.rerender(card(settled, 'done', 'worker')));
  expect(request).toHaveBeenCalledTimes(2);
  const all = ['agent:start×1', 's1×1', 's2×1', 's3×1', 's4×2', 's5×1', 's6×2', 's7×1', 's8×1'];
  expect(rows()).toEqual(all);

  await act(async () => refresh.resolve(page(['s3', 1], ['s4', 2], ['s5', 1], ['s6', 2], ['s7', 1], ['s8', 1])));
  expect(rows()).toEqual(all);
});

it('keeps the fuller saved copy of a message the live row draws cut down to its last steps', async () => {
  request.mockResolvedValueOnce(page(['s1', 1], ['s4', 3]));
  render(card([message('s4', 1), message('s5')], 'going'));
  await screen.findByText('s1×1');
  expect(rows()).toEqual(['s1×1', 's4×3', 's5×1']);
});
