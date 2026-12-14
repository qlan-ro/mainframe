/** A streaming part whose presentation sources run ahead of its text keeps its element and what it showed. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { convertAcpItems } from '../../../view-model/convert-acp-item';
import { flush, installRevealClock, tick } from '../../../parts/__tests__/transcript-harness';
import { RunThread } from './run-fixture';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

installRevealClock();

const M = '_mainframe.dev';
const CHUNKS = ['All of the crates', ' should', ' be', ' inspected', ' before', ' delivery.', ' The new labels help.'];
const FULL = CHUNKS.join('');

function sources(kind: 'message' | 'thought', end: number) {
  const presentation = {
    version: 1,
    provider: 'codex',
    turnId: 'q4',
    state: 'running',
    phase: 'commentary',
    finalEligible: false,
  };
  const target = { type: 'text', contentBlockIndex: 0, startUtf16: 0, endUtf16: end };
  return {
    version: 1,
    sources: [{ sourceMessageId: `${kind}-src`, sourceBlockIndex: 0, presentation, streaming: true, target }],
  };
}

/** The daemon's throttled order: the item restates its sources for the next length, then the text arrives. */
function frames(kind: 'message' | 'thought') {
  const upsert = kind === 'message' ? 'agent_message' : 'agent_thought';
  const meta = (end: number, created = false) => ({
    [M]: {
      ...(created && { created: true }),
      containerId: 'c1',
      streaming: true,
      turn: { id: 'turn:u1', part: 0, role: kind === 'message' ? 'answer' : 'work' },
      presentationSources: sources(kind, end),
    },
  });
  let end = 0;
  return CHUNKS.flatMap((chunk, index) => {
    end += chunk.length;
    if (index === 0)
      return [
        [{ sessionUpdate: upsert, messageId: 'a1', content: [{ type: 'text', text: chunk }], _meta: meta(end, true) }],
      ];
    return [
      [{ sessionUpdate: upsert, messageId: 'a1', _meta: meta(end) }],
      [{ sessionUpdate: `${upsert}_chunk`, messageId: 'a1', content: { type: 'text', text: chunk } }],
    ];
  });
}

function stream() {
  const acc = new AcpItemAccumulator();
  let state: ChatThreadState = reduceChatThreadState(
    { ...createChatThreadState('chat'), authoritativeItemStreaming: true, loadState: { type: 'ready' } },
    { type: 'run.started' },
  );
  const apply = (updates: readonly object[]) => {
    for (const update of updates) acc.apply(update as never);
    const messages = convertAcpItems(acc.itemsInOrder, () => new Date(0));
    state = reduceChatThreadState(state, { type: 'transcript.updated', messages });
    return state;
  };
  const turn = { id: 'turn:u1', part: 0, role: 'prompt' };
  const prompt = { created: true, containerId: 'u1', turn };
  apply([
    { sessionUpdate: 'user_message', messageId: 'u1', content: [{ type: 'text', text: 'Go' }], _meta: { [M]: prompt } },
  ]);
  return { apply, state: () => state };
}

/** The reply's text as drawn; a thought shows its words only while open. */
function drawn(kind: 'message' | 'thought'): Element | undefined {
  if (kind === 'message')
    return [...document.querySelectorAll('[data-text-part]')].find((el) => el.textContent?.startsWith('A'));
  return document.querySelector('[data-testid="chat-thought-c1-0-body"] p') ?? undefined;
}

it.each(['message', 'thought'] as const)(
  'keeps a streaming %s and its revealed text across a source gap',
  async (kind) => {
    let opened = kind === 'message';
    const session = stream();
    const view = render(<RunThread state={session.state()} rootId="streaming-sources" />);
    await flush();
    let node: Element | undefined;
    let shown = '';
    for (const batch of frames(kind)) {
      const state = session.apply(batch);
      await act(async () => view.rerender(<RunThread state={state} rootId="streaming-sources" />));
      await flush();
      const toggle = opened ? null : screen.queryByTestId('chat-thought-c1-0-toggle');
      if (toggle) {
        if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
        opened = true;
      }
      for (let frame = 0; frame < 3; frame++) {
        tick(16);
        const current = drawn(kind);
        if (!current && !node) continue;
        node ??= current;
        expect(current).toBe(node);
        expect(current!.textContent!.startsWith(shown)).toBe(true);
        shown = current!.textContent!;
      }
    }
    tick(5000);
    expect(drawn(kind)).toBe(node);
    expect(drawn(kind)?.textContent).toBe(FULL);
  },
);
