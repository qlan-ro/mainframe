import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChatSession } from '../session';
import { FakeSessionClient, agentMessage, fakeSink, idle, replayReply } from './session-kit';

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

const tick = () => vi.advanceTimersByTimeAsync(0);
const projectedIds = () => (sink.setMessages.mock.lastCall![0] as Array<{ id: string }>).map((m) => m.id);

/** Attach, replay one item, and settle the turn — the starting point for every convergence path. */
async function attachWithOneItem(): Promise<void> {
  client.resume.mockResolvedValue(replayReply(1));
  await session.attach(client);
  client.emitUpdate('chat_1', agentMessage('msg_1', 'one', 'dmsg_1'));
  client.emitUpdate('chat_1', idle());
  client.emitQueueState('chat_1', []);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  sink = fakeSink();
  session = new ChatSession('chat_1', sink);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ChatSession transcript_cleared', () => {
  it('blanks the transcript at once and re-replays from the start', async () => {
    await attachWithOneItem();
    expect(projectedIds()).toEqual(['dmsg_1']);

    client.emitTranscriptCleared('chat_1');

    expect(sink.setMessages).toHaveBeenLastCalledWith([]);
    expect(client.resume).toHaveBeenCalledTimes(2);
    expect(client.cursor(1)).toEqual({ type: 'start' });
  });

  it('accepts an empty re-replay after the wipe instead of restoring the old items', async () => {
    await attachWithOneItem();

    client.resume.mockResolvedValue(replayReply(0));
    client.emitTranscriptCleared('chat_1');
    await tick();
    client.emitQueueState('chat_1', []);

    expect(sink.setMessages).toHaveBeenLastCalledWith([]);
  });

  it('drops the queued prompts along with the transcript', async () => {
    client.resume.mockResolvedValue(replayReply(0));
    await session.attach(client);
    client.emitQueueState('chat_1', [
      { messageId: 'dmsg_q', chatId: 'chat_1', uuid: 'u', content: 'later', timestamp: '2026-07-08T10:15:30.000Z' },
    ]);
    expect(projectedIds()).toEqual(['dmsg_q']);

    client.emitTranscriptCleared('chat_1');

    expect(sink.setMessages).toHaveBeenLastCalledWith([]);
  });

  it('ignores a wipe announced for another session', async () => {
    await attachWithOneItem();

    client.emitTranscriptCleared('chat_other');

    expect(client.resume).toHaveBeenCalledTimes(1);
    expect(projectedIds()).toEqual(['dmsg_1']);
  });
});

describe('ChatSession resync', () => {
  it('re-replays from the start', async () => {
    await attachWithOneItem();

    client.emitResync('chat_1');
    await tick();

    expect(client.resume).toHaveBeenCalledTimes(2);
    expect(client.cursor(1)).toEqual({ type: 'start' });
  });

  it('serializes concurrent resyncs into one re-replay', async () => {
    await attachWithOneItem();
    let release = () => {};
    client.resume.mockReturnValue(new Promise((resolve) => (release = () => resolve(replayReply(1)))));

    client.emitResync('chat_1');
    client.emitResync('chat_1');
    client.emitResync('chat_1');
    release();
    await tick();

    expect(client.resume).toHaveBeenCalledTimes(2);
  });

  it('ignores a resync announced for another session', async () => {
    await attachWithOneItem();

    client.emitResync('chat_other');
    await tick();

    expect(client.resume).toHaveBeenCalledTimes(1);
  });

  it('re-replays through the retry backoff when the resume fails', async () => {
    await attachWithOneItem();
    client.resume.mockRejectedValue(new Error('daemon busy'));

    client.emitResync('chat_1');
    await vi.advanceTimersByTimeAsync(999);
    expect(client.resume).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(client.resume).toHaveBeenCalledTimes(3);
  });
});

describe('ChatSession empty-refresh guard', () => {
  it('keeps the held transcript when a full replay reports no items', async () => {
    await attachWithOneItem();

    session.detach();
    client.resume.mockResolvedValue(replayReply(0));
    await session.attach(client);
    client.emitQueueState('chat_1', []);

    expect(projectedIds()).toEqual(['dmsg_1']);
  });

  it('drops the held transcript when the full replay does have items', async () => {
    await attachWithOneItem();

    session.detach();
    client.resume.mockResolvedValue(replayReply(5));
    await session.attach(client);
    client.emitUpdate('chat_1', agentMessage('msg_2', 'two', 'dmsg_2'));
    client.emitQueueState('chat_1', []);

    expect(projectedIds()).toEqual(['dmsg_2']);
  });

  it('refuses an empty full replay that a gap resume fell back to', async () => {
    await attachWithOneItem();

    client.resume.mockResolvedValue(replayReply(0, true));
    client.emitGap();
    await tick();
    client.emitQueueState('chat_1', []);

    expect(projectedIds()).toEqual(['dmsg_1']);
  });

  it('accepts a populated full replay that a gap resume fell back to', async () => {
    await attachWithOneItem();

    client.resume.mockResolvedValue(replayReply(4, true));
    client.emitGap();
    await tick();
    client.emitUpdate('chat_1', agentMessage('msg_9', 'fresh', 'dmsg_9'));
    client.emitQueueState('chat_1', []);

    expect(projectedIds()).toEqual(['dmsg_9']);
  });

  it('does not guard the very first replay of an empty chat', async () => {
    client.resume.mockResolvedValue(replayReply(0));

    await session.attach(client);
    client.emitQueueState('chat_1', []);

    expect(sink.setMessages).toHaveBeenLastCalledWith([]);
    expect(sink.replayComplete).toHaveBeenCalledTimes(1);
  });
});

describe('ChatSession failed resume', () => {
  it('stops awaiting a replay end, so a later queue_state is a live update, not a replay close', async () => {
    await attachWithOneItem();
    expect(sink.replayComplete).toHaveBeenCalledTimes(1);

    client.resume.mockRejectedValue(new Error('daemon busy'));
    client.emitGap();
    await tick();

    client.emitQueueState('chat_1', [
      { messageId: 'dmsg_q', chatId: 'chat_1', uuid: 'u', content: 'later', timestamp: '2026-07-08T10:15:30.000Z' },
    ]);
    await tick();

    expect(sink.replayComplete).toHaveBeenCalledTimes(1);
    expect(projectedIds()).toEqual(['dmsg_1', 'dmsg_q']);
  });
});
