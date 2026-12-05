import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChatSession } from '../session';
import { FakeSessionClient, agentMessage, fakeSink, idle, replayReply, running } from './session-kit';

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

// Zero milliseconds only drains immediate queue and user-echo refreshes.
const tick = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-01T00:00:00.000Z'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  sink = fakeSink();
  session = new ChatSession('chat_1', sink);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ChatSession attach', () => {
  it('resumes the chat from the start of the transcript', async () => {
    client.resume.mockResolvedValue(replayReply(2));

    await session.attach(client);

    expect(client.resume).toHaveBeenCalledTimes(1);
    expect(client.resume).toHaveBeenCalledWith(
      'chat_1',
      '',
      { type: 'start' },
      expect.objectContaining({
        owner: expect.any(Object),
        onReply: expect.any(Function),
        onSettled: expect.any(Function),
      }),
    );
    expect(session.isSubscribed).toBe(true);
  });

  it('projects the replayed transcript and reports the replay complete on the closing queue_state', async () => {
    client.resume.mockResolvedValue(replayReply(1));
    await session.attach(client);

    client.emitUpdate('chat_1', agentMessage('msg_1', 'Running the tests', 'dmsg_1'));
    client.emitUpdate('chat_1', idle());
    client.emitQueueState('chat_1', []);

    expect(sink.replayComplete).toHaveBeenCalledTimes(1);
    expect(sink.setMessages).toHaveBeenLastCalledWith([
      {
        id: 'dmsg_1',
        chatId: 'chat_1',
        type: 'assistant',
        content: [
          {
            type: 'text',
            text: 'Running the tests',
            segment: { itemId: 'msg_1', key: '["msg_1",0]', origin: 'replay', streaming: false },
          },
        ],
        timestamp: '2026-09-01T10:00:00.000Z',
      },
    ]);
  });

  it('appends the queued prompts the closing queue_state carries', async () => {
    client.resume.mockResolvedValue(replayReply(0));
    await session.attach(client);

    client.emitQueueState('chat_1', [
      {
        messageId: 'dmsg_0003',
        chatId: 'chat_1',
        uuid: 'a1b2c3d4',
        content: 'Continue with the fix',
        timestamp: '2026-07-08T10:15:30.000Z',
      },
    ]);

    expect(sink.setMessages).toHaveBeenLastCalledWith([
      {
        id: 'dmsg_0003',
        chatId: 'chat_1',
        type: 'user',
        content: [{ type: 'text', text: 'Continue with the fix' }],
        timestamp: '2026-07-08T10:15:30.000Z',
        metadata: { queued: true },
      },
    ]);
  });

  it('ignores frames addressed to another session', async () => {
    await session.attach(client);
    sink.setMessages.mockClear();

    client.emitUpdate('chat_other', agentMessage('msg_1', 'not mine'));
    client.emitQueueState('chat_other', []);
    await vi.advanceTimersByTimeAsync(120);

    expect(sink.setMessages).not.toHaveBeenCalled();
    expect(sink.replayComplete).not.toHaveBeenCalled();
  });

  it('publishes the user message on the immediate timer', async () => {
    await session.attach(client);
    client.emitQueueState('chat_1', []);
    sink.setMessages.mockClear();

    client.emitUpdate('chat_1', {
      sessionUpdate: 'user_message_chunk',
      messageId: 'msg_user',
      content: { type: 'text', text: 'Continue' },
    });
    await tick();

    expect(sink.setMessages).toHaveBeenCalledTimes(1);
    expect(sink.setMessages.mock.lastCall?.[0][0]).toMatchObject({
      type: 'user',
      content: [{ type: 'text', text: 'Continue' }],
    });
  });

  it('publishes the held prompt before announcing a new run', async () => {
    await session.attach(client);
    client.emitQueueState('chat_1', []);
    client.emitUpdate('chat_1', idle());
    sink.setMessages.mockClear();
    client.emitUpdate('chat_1', {
      sessionUpdate: 'user_message_chunk',
      messageId: 'msg_user',
      content: { type: 'text', text: 'Continue' },
    });
    client.emitUpdate('chat_1', running());

    expect(sink.setMessages.mock.lastCall?.[0][0]?.type).toBe('user');
    expect(sink.setMessages.mock.invocationCallOrder[0]!).toBeLessThan(
      sink.setRunState.mock.invocationCallOrder.at(-1)!,
    );
  });

  it('coalesces a burst of live frames into one projection', async () => {
    await session.attach(client);
    client.emitQueueState('chat_1', []);
    sink.setMessages.mockClear();

    client.emitUpdate('chat_1', agentMessage('msg_1', 'one', 'dmsg_1'));
    await vi.advanceTimersByTimeAsync(32);
    client.emitUpdate('chat_1', agentMessage('msg_2', 'two', 'dmsg_2'));
    await vi.advanceTimersByTimeAsync(31);
    expect(sink.setMessages).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(sink.setMessages).toHaveBeenCalledTimes(1);
    expect(sink.setMessages.mock.calls[0]![0]).toHaveLength(2);
  });
});

describe('ChatSession run state', () => {
  it('reports the turn state from state_update and never projects on it alone', async () => {
    await session.attach(client);
    client.emitQueueState('chat_1', []);
    sink.setMessages.mockClear();

    client.emitUpdate('chat_1', running());
    client.emitUpdate('chat_1', idle());
    await vi.advanceTimersByTimeAsync(120);

    expect(sink.setRunState.mock.calls).toEqual([['running'], ['idle']]);
    expect(sink.setMessages).not.toHaveBeenCalled();
  });

  it('flushes pending text at idle and cancels the later refresh', async () => {
    await session.attach(client);
    client.emitQueueState('chat_1', []);
    sink.setMessages.mockClear();

    client.emitUpdate('chat_1', running());
    client.emitUpdate('chat_1', agentMessage('msg_1', 'final text', 'dmsg_1'));
    client.emitUpdate('chat_1', idle());

    expect(sink.setMessages.mock.lastCall?.[0][0]?.content[0]).toMatchObject({ text: 'final text' });
    await vi.advanceTimersByTimeAsync(120);
    expect(sink.setMessages).toHaveBeenCalledTimes(1);
  });

  it('republishes when the turn ends cancelled, so the stopped turn is marked, and clears the mark when a turn starts', async () => {
    await session.attach(client);
    client.emitQueueState('chat_1', []);
    client.emitUpdate('chat_1', agentMessage('msg_1', 'working', 'dmsg_1'));
    client.emitUpdate('chat_1', running());
    await tick();
    sink.setMessages.mockClear();

    client.emitUpdate('chat_1', { sessionUpdate: 'state_update', state: 'idle', stopReason: 'cancelled' });
    await tick();
    expect(sink.setMessages).toHaveBeenCalledTimes(1);
    expect(sink.setMessages.mock.lastCall![0].at(-1).metadata).toMatchObject({ interrupted: true });

    client.emitUpdate('chat_1', running());
    await tick();
    expect(sink.setMessages).toHaveBeenCalledTimes(2);
    expect(sink.setMessages.mock.lastCall![0].at(-1).metadata?.interrupted).toBeUndefined();
  });
});

describe('ChatSession cursor resume', () => {
  it('converges from the last settled item when the same client attaches again', async () => {
    client.resume.mockResolvedValue(replayReply(2));
    await session.attach(client);
    client.emitUpdate('chat_1', agentMessage('msg_1', 'one', 'dmsg_1'));
    client.emitUpdate('chat_1', agentMessage('msg_2', 'two', 'dmsg_2'));
    client.emitUpdate('chat_1', idle());
    client.emitQueueState('chat_1', []);

    await session.attach(client);

    expect(client.cursor(1)).toEqual({ type: 'item', itemId: 'msg_2' });
  });

  it('resumes from the start again when no turn has settled yet', async () => {
    await session.attach(client);
    client.emitUpdate('chat_1', agentMessage('msg_1', 'streaming', 'dmsg_1'));
    client.emitQueueState('chat_1', []);

    await session.attach(client);

    expect(client.cursor(1)).toEqual({ type: 'start' });
  });

  it('keeps the held items across a cursor resume', async () => {
    client.resume.mockResolvedValue(replayReply(1));
    await session.attach(client);
    client.emitUpdate('chat_1', agentMessage('msg_1', 'one', 'dmsg_1'));
    client.emitUpdate('chat_1', idle());
    client.emitQueueState('chat_1', []);

    client.resume.mockResolvedValue(replayReply(2, false));
    await session.attach(client);
    client.emitUpdate('chat_1', agentMessage('msg_2', 'two', 'dmsg_2'));
    client.emitQueueState('chat_1', []);

    expect(sink.setMessages.mock.lastCall![0].map((m: { id: string }) => m.id)).toEqual(['dmsg_1', 'dmsg_2']);
    expect(sink.replayComplete).toHaveBeenCalledTimes(2);
  });

  it('converges through the cursor when the client reports a gap', async () => {
    client.resume.mockResolvedValue(replayReply(1));
    await session.attach(client);
    client.emitUpdate('chat_1', agentMessage('msg_1', 'one', 'dmsg_1'));
    client.emitUpdate('chat_1', idle());
    client.emitQueueState('chat_1', []);

    client.emitGap();
    await tick();

    expect(client.resume).toHaveBeenCalledTimes(2);
    expect(client.cursor(1)).toEqual({ type: 'item', itemId: 'msg_1' });
  });

  it('ignores a gap that arrives before the first replay lands', async () => {
    client.resume.mockReturnValue(new Promise(() => {}));
    void session.attach(client);
    await Promise.resolve();

    client.emitGap();
    await tick();

    expect(client.resume).toHaveBeenCalledTimes(1);
  });

  it('survives a resume that rejects on a gap', async () => {
    client.resume.mockResolvedValue(replayReply(1));
    await session.attach(client);
    client.emitUpdate('chat_1', idle());
    client.emitQueueState('chat_1', []);

    client.resume.mockRejectedValue(new Error('daemon busy'));
    client.emitGap();
    await tick();

    expect(client.resume).toHaveBeenCalledTimes(2);
    expect(session.isSubscribed).toBe(true);
  });

  it('full-replays again when the first attach never landed', async () => {
    client.resume.mockRejectedValueOnce(new Error('daemon busy'));
    await expect(session.attach(client)).rejects.toThrow('daemon busy');

    client.resume.mockResolvedValue(replayReply(3));
    await session.attach(client);

    expect(client.resume).toHaveBeenCalledTimes(2);
    expect(client.cursor(1)).toEqual({ type: 'start' });
  });
});
