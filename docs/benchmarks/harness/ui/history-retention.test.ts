import assert from 'node:assert/strict';
import { loadavg } from 'node:os';
import { setImmediate } from 'node:timers/promises';
import { it, vi } from 'vitest';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { HistoryAroundResult, SessionUpdate } from '@qlan-ro/mainframe-types';
import { AcpSessionPlane } from '@/features/chat/controller/acp-session-plane';
import { AcpSessionPlane as Baseline } from '@/features/chat/controller/acp-session-plane.ts?baseline';
import {
  CHAT_ID,
  makeFakeAcpClient,
  SESSION_CWD,
  flushMicrotasks,
} from '@/features/chat/controller/__tests__/acp-test-kit';
import { turns } from '@/features/chat/controller/__tests__/acp-history-kit';
import { useUiPrefs } from '@/store/ui-prefs';

function read(n: number): SessionUpdate {
  const toolCallId = 'read-' + n;
  const text = Buffer.from(toolCallId.padEnd(8192, 'x')).toString('ascii');
  return {
    sessionUpdate: 'tool_call_update',
    toolCallId,
    title: 'Read',
    status: 'completed',
    content: [{ type: 'content', content: { type: 'text', text } }],
    _meta: { '_mainframe.dev': { containerId: toolCallId } },
  };
}

function page(first: number): HistoryAroundResult {
  return {
    firstItemId: 'read-' + first,
    lastItemId: 'read-' + (first + 100),
    hasBefore: false,
    hasAfter: true,
    updates: Array.from({ length: 101 }, (_, i) => read(first + i)),
  };
}

async function collect() {
  for (let i = 0; i < 2; i++) {
    await setImmediate();
    global.gc!();
  }
  return process.memoryUsage().heapUsed;
}

async function trial(Plane: typeof AcpSessionPlane, count: number) {
  let state = createChatThreadState(CHAT_ID);
  const plane = new Plane({
    getChatId: () => CHAT_ID,
    dispatch: (event) => {
      state = reduceChatThreadState(state, event);
    },
    resolveSessionCwd: async () => SESSION_CWD,
    isDisposed: () => false,
  });
  const client = makeFakeAcpClient({ capabilities: { historyAround: true, windowedHistory: true }, holdReplay: true });
  let first = 0;
  client.historyAround = async () => {
    const result = page(first);
    first += 100;
    return result;
  };
  const attached = plane.attach(client);
  await flushMicrotasks();
  for (const update of turns(5, 6)) client.emitUpdate(CHAT_ID, update);
  client.emitReplayComplete(CHAT_ID);
  await attached;
  plane.history.reset({ hasMore: true, floorItemId: 'u5' });
  const before = await collect();
  assert(await plane.history.load('read-50'));
  for (let i = 101; i < count; i += 100) assert(await plane.history.loadLater());
  assert.equal(state.windowMessages?.length, count);
  assert(state.windowMessages!.every(({ content }) => Array.isArray(content) && content[0]?.result?.length === 8192));
  const refs = state.windowMessages!.map((message) => new WeakRef(message));
  assert(plane.history.returnToTail());
  assert.equal(state.windowMessages, null);
  const bytes = (await collect()) - before;
  const retained = refs.filter((ref) => ref.deref()).length;
  assert.equal(state.messages.length, 4);
  assert(plane.isAttached);
  plane.dispose();
  return { bytes, retained };
}

it('releases the closed window while the live session stays attached', async () => {
  vi.stubGlobal('window', new EventTarget());
  useUiPrefs.setState({ transcriptScroller: 'plain', historyTurns: 2 });
  const rounds = Number(process.env.BENCH_ROUNDS ?? 12);
  assert(Number.isSafeInteger(rounds) && rounds > 0);
  for (const count of [101, 501]) {
    const arms = { base: Baseline, current: AcpSessionPlane };
    let survivors = 0;
    for (let round = -2; round < rounds; round++) {
      const order = ['base', 'current'] as const;
      for (const arm of round % 2 ? [...order].reverse() : order) {
        const load = loadavg()[0];
        const result = await trial(arms[arm], count);
        if (round < 0) continue;
        process.stdout.write(JSON.stringify({ count, round, arm, load, ...result }) + '\n');
        if (arm === 'current') survivors += result.retained;
      }
    }
    assert.equal(survivors, 0);
  }
});
