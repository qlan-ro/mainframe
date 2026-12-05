import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { flush } from './fake-socket';
import { encodeBatch, marker, replayBatch, replayConnected, replyResume } from './facade-kit';
import { agentMessage, fakeSink, idle } from './session-kit';

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe('replay batches', () => {
  it('delivers each update in order, as individual session updates, before replay_complete', async () => {
    const { client, socket } = await replayConnected();
    const events: string[] = [];
    client.onSessionUpdate((_id, update, context) => {
      events.push(`${update.sessionUpdate}:${context?.kind}`);
    });
    client.onReplayComplete(() => events.push('complete'));
    const pending = client.resume('chat', '', { type: 'start' });
    replyResume(socket);
    replayBatch(socket, [agentMessage('A', 'one'), idle()]);
    marker(socket);
    await pending;
    expect(events).toEqual(['agent_message:replay', 'state_update:replay', 'complete']);
    client.disconnect();
  });

  it('opts into compressed replay at initialize', async () => {
    const { socket } = await replayConnected();
    const params = (socket.sent[0] as { params: { _meta: unknown } }).params;
    expect(params._meta).toEqual({
      '_mainframe.dev': {
        revisionCursors: true,
        compressedReplay: true,
        replayResultPreviews: true,
        windowedHistory: true,
        lazyToolImages: true,
      },
    });
  });

  describe('end to end through a chat session', () => {
    async function attach(deliver: (socket: Awaited<ReturnType<typeof replayConnected>>['socket']) => void) {
      const { client, socket } = await replayConnected(true, { itemCreationMarkers: false });
      const sink = fakeSink();
      const session = new ChatSession('chat', sink);
      const attached = session.attach(client);
      await flush();
      replyResume(socket);
      deliver(socket);
      await attached;
      return { client, session, sink };
    }

    it('publishes the replay carried by batches exactly like per-update frames', async () => {
      const { client, session, sink } = await attach((socket) => {
        replayBatch(socket, [agentMessage('A', 'first'), agentMessage('B', 'second')]);
        replayBatch(socket, [idle()]);
        marker(socket);
      });
      const published = sink.publishTranscript.mock.lastCall![0];
      expect(published.messages.map((m) => m.id)).toEqual(['A', 'B']);
      expect(JSON.stringify(published.messages[1])).toContain('second');
      expect(published.runState).toBe('idle');
      expect(published.historyLoaded).toBe(true);
      session.dispose();
      client.disconnect();
    });

    it('does not publish a replay whose batch cannot be inflated', async () => {
      const { client, session, sink } = await attach((socket) => {
        replayBatch(socket, [agentMessage('A', 'first')], { data: btoa('not zlib') });
        marker(socket);
      });
      expect(sink.publishTranscript).not.toHaveBeenCalled();
      session.dispose();
      client.disconnect();
    });

    it('does not publish a replay with an unsupported batch encoding', async () => {
      const { client, session, sink } = await attach((socket) => {
        replayBatch(socket, [agentMessage('A', 'first')], { encoding: 'zstd+base64' });
        marker(socket);
      });
      expect(sink.publishTranscript).not.toHaveBeenCalled();
      session.dispose();
      client.disconnect();
    });

    it('does not publish a replay whose batch is not an array', async () => {
      const { client, session, sink } = await attach((socket) => {
        replayBatch(socket, [], { data: encodeBatch({ updates: [] }) });
        marker(socket);
      });
      expect(sink.publishTranscript).not.toHaveBeenCalled();
      session.dispose();
      client.disconnect();
    });

    it('drops a malformed update inside a batch and keeps the rest', async () => {
      const { client, session, sink } = await attach((socket) => {
        replayBatch(socket, [agentMessage('A', 'first'), { sessionUpdate: 'bogus' }, idle()]);
        marker(socket);
      });
      expect(sink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id)).toEqual(['A']);
      session.dispose();
      client.disconnect();
    });

    it('routes a batch outside any resume exactly like the same frames sent one by one', async () => {
      const { client, socket } = await replayConnected(true, { itemCreationMarkers: false });
      const seen: Array<[string, unknown]> = [];
      client.onSessionUpdate((id, _update, context) => seen.push([id, context]));
      replayBatch(socket, [agentMessage('A', 'stray'), idle()]);
      socket.receive({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: 'chat', update: idle() },
      });
      expect(seen).toEqual([
        ['chat', undefined],
        ['chat', undefined],
        ['chat', undefined],
      ]);
      client.disconnect();
    });
  });
});
