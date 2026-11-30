/**
 * Turn rows on the session plane (todo #467): what the daemon says of each
 * turn travels with the items it describes. A full replay's rows stage with
 * its items and publish with them on `replay_complete`; a daemon-aborted
 * replay discards both, as does one whose snapshot lost a message; live
 * `turn_update`s and a cursor replay's rows change the live book at once.
 */
import { describe, expect, it, vi } from 'vitest';
import type { TurnRowInfo } from '@/lib/daemon/acp-turn-rows';
import type { ChatStateEvent } from '../chat-thread-state';
import { AcpSessionPlane, type AcpSessionPlaneHost } from '../acp-session-plane';
import { CHAT_ID, makeFakeAcpClient, type FakeAcpClient } from './acp-test-kit';
import { tick } from './acp-attachment-support';

const STAGED = { itemCreationMarkers: true, replayComplete: true, turnRows: true };
const RUNNING = { phase: 'running', needsYou: false } as const;
const ENDED = { phase: 'ended', end: 'finished', needsYou: false } as const;

function makeHost(): AcpSessionPlaneHost & { dispatch: ReturnType<typeof vi.fn<(event: ChatStateEvent) => void>> } {
  return { getChatId: () => CHAT_ID, dispatch: vi.fn<(event: ChatStateEvent) => void>(), isDisposed: () => false };
}

/** The turn rows the host last heard of, from any event that carries them. */
function lastTurnRows(host: ReturnType<typeof makeHost>) {
  const events = host.dispatch.mock.calls.map(([event]) => event);
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    if (event.type === 'turns.updated' || (event.type === 'transcript.updated' && event.turnRows)) {
      return Object.fromEntries(event.turnRows!);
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

async function replayRows(client: FakeAcpClient, rows: Array<{ info: TurnRowInfo; ids: string[] }>, full = true) {
  client.nextResumeMeta = { itemCount: rows.flatMap((row) => row.ids).length, fullReplay: full };
  await tick();
  for (const { info, ids } of rows) {
    client.emitTurnRow(CHAT_ID, info);
    for (const id of ids) client.emitUpdate(CHAT_ID, agentMessage(id, info.turnId));
  }
}

describe('AcpSessionPlane — turn rows (todo #467)', () => {
  it('stages a full replay’s rows and publishes them with its items on replay_complete', async () => {
    const client = makeFakeAcpClient({ capabilities: STAGED });
    const host = makeHost();
    const plane = new AcpSessionPlane(host);
    client.nextResumeMeta = { itemCount: 3, fullReplay: true };
    const attached = plane.attach(client);
    await tick();
    client.emitTurnRow(CHAT_ID, { turnId: 'turn:a', origin: 'prompt', state: ENDED, itemsBefore: 4 });
    client.emitUpdate(CHAT_ID, agentMessage('a1', 'turn:a'));
    client.emitTurnRow(CHAT_ID, { turnId: 'turn:b', origin: 'prompt', state: RUNNING, facts: { costUsd: 0.5 } });
    client.emitUpdate(CHAT_ID, agentMessage('b1', 'turn:b'));
    client.emitTurnRow(CHAT_ID, { turnId: 'turn:b', origin: 'prompt', state: RUNNING, continued: true });
    client.emitUpdate(CHAT_ID, agentMessage('b2', 'turn:b'));

    expect(lastTurnRows(host)).toBeUndefined();
    client.emitReplayComplete(CHAT_ID);
    await attached;

    expect(lastTurnRows(host)).toEqual({
      'turn:a': { turnId: 'turn:a', origin: 'prompt', state: ENDED, itemsBefore: 4 },
      'turn:b': { turnId: 'turn:b', origin: 'prompt', state: RUNNING, facts: { costUsd: 0.5 } },
    });
  });

  it('a daemon-aborted full replay discards its rows with its items', async () => {
    const client = makeFakeAcpClient({ capabilities: STAGED });
    const host = makeHost();
    const plane = new AcpSessionPlane(host);
    client.nextResumeMeta = { itemCount: 1, fullReplay: true };
    const attached = plane.attach(client).catch(() => undefined);
    await replayRows(client, [{ info: { turnId: 'turn:a', origin: 'prompt', state: RUNNING }, ids: ['a1'] }]);
    client.emitReplayComplete(CHAT_ID, true);
    await attached;

    expect(lastTurnRows(host)).toBeUndefined();
  });

  it('a live turn_update changes the published turn at once', async () => {
    const client = makeFakeAcpClient({ capabilities: STAGED });
    const host = makeHost();
    const plane = new AcpSessionPlane(host);
    client.nextResumeMeta = { itemCount: 1, fullReplay: true };
    const attached = plane.attach(client);
    await replayRows(client, [{ info: { turnId: 'turn:a', origin: 'prompt', state: RUNNING }, ids: ['a1'] }]);
    client.emitReplayComplete(CHAT_ID);
    await attached;

    client.emitTurnRow(CHAT_ID, { turnId: 'turn:a', state: ENDED });

    expect(lastTurnRows(host)).toEqual({ 'turn:a': { turnId: 'turn:a', origin: 'prompt', state: ENDED } });
  });

  it('a transcript wipe forgets every turn', async () => {
    const client = makeFakeAcpClient({ capabilities: STAGED });
    const host = makeHost();
    const plane = new AcpSessionPlane(host);
    client.nextResumeMeta = { itemCount: 1, fullReplay: true };
    const attached = plane.attach(client);
    await replayRows(client, [{ info: { turnId: 'turn:a', origin: 'prompt', state: ENDED }, ids: ['a1'] }]);
    client.emitReplayComplete(CHAT_ID);
    await attached;

    client.emitTranscriptCleared(CHAT_ID);
    client.emitTurnRow(CHAT_ID, { turnId: 'turn:b', state: RUNNING });

    expect(lastTurnRows(host)).toEqual({ 'turn:b': { turnId: 'turn:b', state: RUNNING } });
  });

  it('a snapshot message that could not be read cancels the replay, keeps the cursor and resumes', async () => {
    const client = makeFakeAcpClient({ capabilities: { ...STAGED, revisionCursors: true } });
    const host = makeHost();
    const plane = new AcpSessionPlane(host);
    client.nextResumeMeta = { itemCount: 2, fullReplay: true, cursor: { epoch: 'e1', revision: 7 } };
    const attached = plane.attach(client).catch(() => undefined);
    await tick();
    client.emitTurnRow(CHAT_ID, { turnId: 'turn:a', origin: 'prompt', state: ENDED });
    client.emitUpdate(CHAT_ID, agentMessage('a1', 'turn:a'));
    // The middle message is lost; the next one still arrives, then the marker.
    client.nextResumeMeta = { itemCount: 3, fullReplay: true, cursor: { epoch: 'e1', revision: 8 } };
    client.emitSnapshotRejected(CHAT_ID);
    client.emitTurnRow(CHAT_ID, { turnId: 'turn:c', origin: 'prompt', state: ENDED });
    client.emitUpdate(CHAT_ID, agentMessage('c1', 'turn:c'));
    client.emitReplayComplete(CHAT_ID);
    await attached;

    expect(lastTurnRows(host)).toBeUndefined();
    expect(host.dispatch.mock.calls.some(([event]) => event.type === 'transcript.updated')).toBe(false);
    // Recovery asks again from the start: the incomplete replay's cursor was never committed.
    expect(client.resumeCalls.map(({ cursor }) => cursor)).toEqual([{ type: 'start' }, { type: 'start' }]);

    await tick();
    for (const [turnId, id] of [
      ['turn:a', 'a1'],
      ['turn:b', 'b1'],
      ['turn:c', 'c1'],
    ] as const) {
      client.emitTurnRow(CHAT_ID, { turnId, origin: 'prompt', state: ENDED });
      client.emitUpdate(CHAT_ID, agentMessage(id, turnId));
    }
    client.emitReplayComplete(CHAT_ID);
    await tick();

    expect(Object.keys(lastTurnRows(host) ?? {})).toEqual(['turn:a', 'turn:b', 'turn:c']);
  });

  it('a rejected snapshot message for another session leaves this replay alone', async () => {
    const client = makeFakeAcpClient({ capabilities: STAGED });
    const host = makeHost();
    const plane = new AcpSessionPlane(host);
    client.nextResumeMeta = { itemCount: 1, fullReplay: true };
    const attached = plane.attach(client);
    await tick();
    client.emitSnapshotRejected('another-chat');
    client.emitTurnRow(CHAT_ID, { turnId: 'turn:a', origin: 'prompt', state: ENDED });
    client.emitUpdate(CHAT_ID, agentMessage('a1', 'turn:a'));
    client.emitReplayComplete(CHAT_ID);
    await attached;

    expect(Object.keys(lastTurnRows(host) ?? {})).toEqual(['turn:a']);
    expect(client.resumeCalls).toHaveLength(1);
  });
});
