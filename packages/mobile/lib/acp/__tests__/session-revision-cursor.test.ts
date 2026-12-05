import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { FakeSessionClient, agentMessage, fakeSink, idle, replayReply } from './session-kit';

let client: FakeSessionClient;
let session: ChatSession;

const tick = () => vi.advanceTimersByTimeAsync(0);

/** Attach to a revision-capable daemon whose first replay returns `cursor`, then settle one item. */
async function attachWithRevision(cursor = { epoch: 'e1', revision: 7 }): Promise<void> {
  client.resume.mockResolvedValue(replayReply(1, true, cursor));
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('A', 'one'));
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  client.mainframeCapabilities = {
    replayComplete: true,
    revisionCursors: true,
  };
  session = new ChatSession('chat', fakeSink());
});
afterEach(() => {
  session.detach();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('revision cursors', () => {
  it('resumes from the reply cursor once the replay completed', async () => {
    await attachWithRevision();
    await session.attach(client);
    expect(client.cursor(0)).toEqual({ type: 'start' });
    expect(client.cursor(1)).toEqual({
      type: 'revision',
      epoch: 'e1',
      revision: 7,
    });
  });

  it('does not commit the reply cursor of an aborted replay', async () => {
    await attachWithRevision();
    client.resume.mockResolvedValue(replayReply(2, false, { epoch: 'e1', revision: 9 }));
    await session.attach(client);
    client.emitUpdate('chat', agentMessage('B', 'partial'));
    client.emitReplayComplete('chat', true);
    await tick();
    await session.attach(client);
    expect(client.cursor(3)).toEqual({
      type: 'revision',
      epoch: 'e1',
      revision: 7,
    });
  });

  it('adopts the cursor of an incremental replay and of a full fallback', async () => {
    await attachWithRevision();
    client.resume.mockResolvedValue(replayReply(2, false, { epoch: 'e1', revision: 9 }));
    await session.attach(client);
    client.emitUpdate('chat', agentMessage('B', 'next'));
    client.emitUpdate('chat', idle());
    client.emitReplayComplete('chat');
    client.resume.mockResolvedValue(replayReply(1, true, { epoch: 'e2', revision: 1 }));
    await session.attach(client);
    client.emitUpdate('chat', agentMessage('C', 'fresh'));
    client.emitUpdate('chat', idle());
    client.emitReplayComplete('chat');
    await session.attach(client);
    expect(client.cursor(2)).toEqual({
      type: 'revision',
      epoch: 'e1',
      revision: 9,
    });
    expect(client.cursor(3)).toEqual({
      type: 'revision',
      epoch: 'e2',
      revision: 1,
    });
  });

  it('keeps the held cursor when a reply carries none', async () => {
    await attachWithRevision();
    client.resume.mockResolvedValue(replayReply(1, false));
    await session.attach(client);
    client.emitReplayComplete('chat');
    await session.attach(client);
    expect(client.cursor(2)).toEqual({
      type: 'revision',
      epoch: 'e1',
      revision: 7,
    });
  });

  it('starts over instead of using an item cursor when no revision is held', async () => {
    client.resume.mockResolvedValue(replayReply(1, true));
    await session.attach(client);
    client.emitUpdate('chat', agentMessage('A', 'one'));
    client.emitUpdate('chat', idle());
    client.emitReplayComplete('chat');
    await session.attach(client);
    expect(client.cursor(1)).toEqual({ type: 'start' });
  });

  describe('_mainframe.dev/cursor', () => {
    it('advances within the epoch and ignores older revisions', async () => {
      await attachWithRevision();
      client.emitCursor('chat', { epoch: 'e1', revision: 12 });
      client.emitCursor('chat', { epoch: 'e1', revision: 10 });
      await session.attach(client);
      expect(client.cursor(1)).toEqual({
        type: 'revision',
        epoch: 'e1',
        revision: 12,
      });
    });

    it('drops the held cursor when the epoch rotated', async () => {
      await attachWithRevision();
      client.emitCursor('chat', { epoch: 'e2', revision: 1 });
      await session.attach(client);
      expect(client.cursor(1)).toEqual({ type: 'start' });
    });

    it('does nothing before a cursor was established', async () => {
      client.resume.mockResolvedValue(replayReply(0, true));
      await session.attach(client);
      client.emitReplayComplete('chat');
      client.emitCursor('chat', { epoch: 'e1', revision: 3 });
      await session.attach(client);
      expect(client.cursor(1)).toEqual({ type: 'start' });
    });

    it('is ignored while a replay is in flight', async () => {
      await attachWithRevision();
      client.resume.mockResolvedValue(replayReply(1, false, { epoch: 'e1', revision: 8 }));
      await session.attach(client);
      client.emitCursor('chat', { epoch: 'e9', revision: 99 });
      client.emitReplayComplete('chat');
      await session.attach(client);
      expect(client.cursor(2)).toEqual({
        type: 'revision',
        epoch: 'e1',
        revision: 8,
      });
    });

    it('is ignored for another chat and after detach', async () => {
      await attachWithRevision();
      client.emitCursor('other', { epoch: 'e1', revision: 50 });
      session.detach();
      expect(client.listenerCount).toBe(0);
      client.emitCursor('chat', { epoch: 'e1', revision: 60 });
      await session.attach(client);
      expect(client.cursor(1)).toEqual({ type: 'start' });
    });
  });

  describe('invalidation', () => {
    it.each([
      ['resync', () => client.emitResync('chat')],
      ['transcript clear', () => client.emitTranscriptCleared('chat')],
    ])('forgets the cursor on a %s', async (_name, signal) => {
      await attachWithRevision();
      client.resume.mockRejectedValue(new Error('offline'));
      signal();
      await tick();
      client.emitGap();
      await tick();
      expect(client.resume.mock.calls.at(-1)?.[2]).toEqual({ type: 'start' });
    });

    it('forgets the cursor when an update names an item the transcript never created', async () => {
      await attachWithRevision();
      client.resume.mockRejectedValue(new Error('offline'));
      client.emitUpdate('chat', {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'ghost',
        title: 'Bash',
        status: 'in_progress',
      });
      await tick();
      session.detach();
      await expect(session.attach(client)).rejects.toThrow();
      expect(client.cursor(client.resume.mock.calls.length - 1)).toEqual({
        type: 'start',
      });
    });
  });

  describe('against a daemon without the capability', () => {
    it('keeps item cursors and ignores a stray reply cursor', async () => {
      client.mainframeCapabilities = { replayComplete: true };
      await attachWithRevision();
      await session.attach(client);
      expect(client.cursor(1)).toEqual({ type: 'item', itemId: 'A' });
    });

    it('keeps item cursors when revision cursors lack replay completion', async () => {
      client.mainframeCapabilities = { revisionCursors: true };
      client.resume.mockResolvedValue(replayReply(1, true, { epoch: 'e1', revision: 7 }));
      await session.attach(client);
      client.emitUpdate('chat', agentMessage('A', 'one'));
      client.emitUpdate('chat', idle());
      client.emitQueueState('chat', []);
      await session.attach(client);
      expect(client.cursor(1)).toEqual({ type: 'item', itemId: 'A' });
    });

    it('falls back to item cursors after reconnecting to a daemon that lost the capability', async () => {
      await attachWithRevision();
      client.mainframeCapabilities = { replayComplete: true };
      client.replaceConnection();
      client.resume.mockResolvedValue(replayReply(1, true));
      client.emitGap();
      await tick();
      client.emitUpdate('chat', agentMessage('A', 'one'));
      client.emitUpdate('chat', idle());
      client.emitReplayComplete('chat');
      client.emitGap();
      await tick();
      expect(client.cursor(2)).toEqual({ type: 'item', itemId: 'A' });
    });
  });
});
