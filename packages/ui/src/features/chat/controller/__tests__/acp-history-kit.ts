/** An `AcpSessionPlane` with a windowed history, against a fake daemon that enforces its stream floor. */
import { vi } from 'vitest';
import type {
  HistoryAroundResult,
  HistoryPageResult,
  MainframeCapabilities,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { HistoryLoadState } from '../acp-history';
import { chunk, planeRig } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks, type FakeAcpClient } from './acp-test-kit';

type AroundParams = Parameters<NonNullable<FakeAcpClient['historyAround']>>[0];
type PageParams = Parameters<NonNullable<FakeAcpClient['historyPage']>>[0];
type TrimParams = Parameters<NonNullable<FakeAcpClient['historyTrim']>>[0];

const message = (sessionUpdate: 'user_message' | 'agent_message', messageId: string, text: string): SessionUpdate => ({
  sessionUpdate,
  messageId,
  content: [{ type: 'text', text }],
  _meta: { '_mainframe.dev': { containerId: messageId } },
});

/** Whole turns: the user message `u<n>` and the answer `a<n>` to it. */
export const turns = (...numbers: number[]): SessionUpdate[] =>
  numbers.flatMap((n) => [
    message('user_message', `u${n}`, `ask ${n}`),
    message('agent_message', `a${n}`, `answer ${n}`),
  ]);

/** The ids of those turns' items. */
export const ids = (...numbers: number[]) => numbers.flatMap((n) => [`u${n}`, `a${n}`]);

/** A window the daemon cuts around a target; it has more on both sides unless told otherwise. */
export function around(numbers: number[], ends: { hasBefore?: boolean; hasAfter?: boolean } = {}): HistoryAroundResult {
  const held = ids(...numbers);
  return {
    updates: turns(...numbers),
    hasBefore: true,
    hasAfter: true,
    ...ends,
    firstItemId: held[0],
    lastItemId: held[held.length - 1],
  };
}

const turnOf = (id: string) => Number(id.slice(1));

/** `live` is what the live window holds, oldest turn first; `steps` adds that many items to a turn's answer. */
export async function historyRig(
  live: number[] = [5, 6],
  missing: Array<keyof MainframeCapabilities> = [],
  steps: Record<number, number> = {},
) {
  const capabilities: MainframeCapabilities = { windowedHistory: true, historyAround: true, historyTrim: true };
  for (const name of missing) delete capabilities[name];
  const rig = planeRig(capabilities);
  const { client, plane, events } = rig;
  // A page is served only from the floor of this connection, and lowers it; a trim only raises it.
  const daemon = { floor: `u${live[0]}` };
  const historyPage = vi.fn(async (params: PageParams, apply: (page: HistoryPageResult) => void) => {
    if (params.before !== daemon.floor) return apply({ hasMore: true, floorItemId: daemon.floor, stale: true });
    const to = turnOf(params.before);
    const from = Math.max(1, to - 2);
    daemon.floor = `u${from}`;
    apply({
      hasMore: from > 1,
      floorItemId: daemon.floor,
      updates: turns(...Array.from({ length: to - from }, (_, index) => from + index)),
    });
  });
  const historyTrim = vi.fn(async ({ floorItemId }: TrimParams): Promise<HistoryPageResult> => {
    daemon.floor = floorItemId;
    return { hasMore: true, floorItemId };
  });
  const historyAround = vi.fn<(params: AroundParams) => Promise<HistoryAroundResult>>();
  Object.assign(client, { historyPage, historyTrim, historyAround });

  const attached = plane.attach(client);
  await flushMicrotasks();
  for (const n of live) {
    for (const update of turns(n)) client.emitUpdate(CHAT_ID, update);
    for (let step = 0; step < (steps[n] ?? 0); step++) client.emitUpdate(CHAT_ID, chunk(`a${n}-${step}`, 'step'));
  }
  rig.complete();
  await attached;
  plane.history.reset({ hasMore: live[0]! > 1, floorItemId: daemon.floor });
  events.length = 0;

  const last = <T extends ChatStateEvent['type']>(type: T) =>
    events.filter((event): event is Extract<ChatStateEvent, { type: T }> => event.type === type).slice(-1)[0];
  return {
    ...rig,
    history: plane.history,
    daemon,
    historyPage,
    historyTrim,
    historyAround,
    state: (): HistoryLoadState | undefined => last('history.window')?.history,
    /** Ids the live transcript last dispatched. */
    liveIds: () => rig.published().slice(-1)[0],
    /** Ids of the window around a target as last dispatched; null once it closed. */
    windowIds: () => last('window.updated')?.messages?.map(({ id }) => id) ?? null,
    windowText: () => JSON.stringify(last('window.updated')?.messages),
    liveText: () => JSON.stringify(last('transcript.updated')?.messages),
  };
}

export type HistoryRig = Awaited<ReturnType<typeof historyRig>>;
