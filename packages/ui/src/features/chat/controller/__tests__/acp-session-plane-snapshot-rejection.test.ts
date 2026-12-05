/**
 * A turn-rows snapshot message the client could not read (todo #467): the
 * replay it belonged to never publishes and its cursor is never committed.
 * Recovery resumes from the saved cursor after a short backoff, counts every
 * rejection within one replay once, and gives up after a bounded number of
 * retries. A rejection that names no session touches only a chat with a resume
 * or replay in flight.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { AcpSessionPlane, type AcpSessionPlaneHost } from '../acp-session-plane';
import {
  SNAPSHOT_RETRY_BACKOFF_MS,
  SNAPSHOT_RETRY_LIMIT,
} from '@qlan-ro/mainframe-client-core/controller/acp-snapshot-rejection';
import { CHAT_ID, makeFakeAcpClient, type FakeAcpClient } from './acp-test-kit';

const STAGED = { itemCreationMarkers: true, replayComplete: true, turnRows: true, revisionCursors: true };
const ENDED = { phase: 'ended', end: 'finished', needsYou: false } as const;

function makeHost(): AcpSessionPlaneHost & { dispatch: ReturnType<typeof vi.fn<(event: ChatStateEvent) => void>> } {
  return { getChatId: () => CHAT_ID, dispatch: vi.fn<(event: ChatStateEvent) => void>(), isDisposed: () => false };
}

function lastTurnIds(host: ReturnType<typeof makeHost>): string[] | undefined {
  const events = host.dispatch.mock.calls.map(([event]) => event);
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    if (event.type === 'turns.updated' || (event.type === 'transcript.updated' && event.turnRows)) {
      return Object.keys(Object.fromEntries(event.turnRows!));
    }
  }
  return undefined;
}

function agentMessage(id: string, turnId: string) {
  return {
    sessionUpdate: 'agent_message' as const,
    messageId: id,
    content: [{ type: 'text' as const, text: id }],
    _meta: { '_mainframe.dev': { created: true, turn: { id: turnId, part: 0, role: 'answer' } } },
  };
}

function sendRow(client: FakeAcpClient, turnId: string, id: string) {
  client.emitTurnRow(CHAT_ID, { turnId, origin: 'prompt', state: ENDED });
  client.emitUpdate(CHAT_ID, agentMessage(id, turnId));
}

/** Lets the resume reply land and its replay window open. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const resumes = (client: FakeAcpClient) => client.resumeCalls.map(({ cursor }) => cursor);

/** An attached plane whose first full replay published `turn:a`. */
async function published() {
  const client = makeFakeAcpClient({ capabilities: STAGED });
  const host = makeHost();
  const plane = new AcpSessionPlane(host);
  client.nextResumeMeta = { itemCount: 1, fullReplay: true, cursor: { epoch: 'e1', revision: 7 } };
  const attached = plane.attach(client);
  await settle();
  sendRow(client, 'turn:a', 'a1');
  client.emitReplayComplete(CHAT_ID);
  await attached;
  return { client, host, plane };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AcpSessionPlane — an unreadable snapshot message (todo #467)', () => {
  it('cancels the replay, keeps the cursor and resumes once after a short backoff', async () => {
    const client = makeFakeAcpClient({ capabilities: STAGED });
    const host = makeHost();
    const plane = new AcpSessionPlane(host);
    client.nextResumeMeta = { itemCount: 3, fullReplay: true, cursor: { epoch: 'e1', revision: 7 } };
    const attached = plane.attach(client).catch(() => undefined);
    await settle();
    sendRow(client, 'turn:a', 'a1');
    // Two messages of the same snapshot are lost: one replay, one retry.
    client.emitSnapshotRejected(CHAT_ID);
    client.emitSnapshotRejected(CHAT_ID);
    sendRow(client, 'turn:c', 'c1');
    client.emitReplayComplete(CHAT_ID);
    await attached;

    expect(lastTurnIds(host)).toBeUndefined();
    expect(host.dispatch.mock.calls.some(([event]) => event.type === 'transcript.updated')).toBe(false);
    expect(client.resumeCalls).toHaveLength(1);

    client.nextResumeMeta = { itemCount: 3, fullReplay: true, cursor: { epoch: 'e1', revision: 8 } };
    await vi.advanceTimersByTimeAsync(SNAPSHOT_RETRY_BACKOFF_MS);
    // The incomplete replay's cursor was never committed: the retry asks from the start again.
    expect(resumes(client)).toEqual([{ type: 'start' }, { type: 'start' }]);
    for (const [turnId, id] of [
      ['turn:a', 'a1'],
      ['turn:b', 'b1'],
      ['turn:c', 'c1'],
    ] as const)
      sendRow(client, turnId, id);
    client.emitReplayComplete(CHAT_ID);
    await settle();

    expect(lastTurnIds(host)).toEqual(['turn:a', 'turn:b', 'turn:c']);
  });

  it('stops after a bounded number of retries when every replay carries the same bad chunk', async () => {
    const { client, host } = await published();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    client.nextResumeMeta = { itemCount: 2, fullReplay: false, cursor: { epoch: 'e1', revision: 9 } };
    client.emitGap();
    let served = 1;
    for (let round = 0; round < 8; round++) {
      await vi.advanceTimersByTimeAsync(SNAPSHOT_RETRY_BACKOFF_MS * (SNAPSHOT_RETRY_LIMIT + 1));
      while (served < client.resumeCalls.length) {
        served += 1;
        client.emitSnapshotRejected(CHAT_ID);
        client.emitSnapshotRejected(CHAT_ID);
        client.emitReplayComplete(CHAT_ID);
      }
    }

    // The attach, the gap's resume, then the retries: every one from the same saved cursor.
    expect(client.resumeCalls).toHaveLength(2 + SNAPSHOT_RETRY_LIMIT);
    const gapCursor = client.resumeCalls[1]!.cursor;
    expect(gapCursor).not.toEqual({ type: 'start' });
    expect(resumes(client).slice(2)).toEqual(Array(SNAPSHOT_RETRY_LIMIT).fill(gapCursor));
    // The transcript the chat had stays, and the give-up is logged once.
    expect(lastTurnIds(host)).toEqual(['turn:a']);
    expect(warn.mock.calls.filter(([line]) => String(line).includes('gave up'))).toHaveLength(1);
  });

  it('leaves an idle chat untouched when the rejected message named no session', async () => {
    const { client } = await published();
    client.emitSnapshotRejected(undefined);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_RETRY_BACKOFF_MS * 4);

    expect(client.resumeCalls).toHaveLength(1);
  });

  it('recovers a chat with a replay in flight when the rejected message named no session', async () => {
    const client = makeFakeAcpClient({ capabilities: STAGED });
    const plane = new AcpSessionPlane(makeHost());
    client.nextResumeMeta = { itemCount: 1, fullReplay: true };
    const attached = plane.attach(client).catch(() => undefined);
    await settle();
    client.emitSnapshotRejected(undefined);
    client.emitReplayComplete(CHAT_ID);
    await attached;
    await vi.advanceTimersByTimeAsync(SNAPSHOT_RETRY_BACKOFF_MS);

    expect(client.resumeCalls).toHaveLength(2);
  });
});
