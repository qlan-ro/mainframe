import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChatSession } from '../session';
import { FakeSessionClient, agentMessage, fakeSink } from './session-kit';

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

/** Runs the 0 ms projection tick a live frame schedules. */
const tick = () => vi.advanceTimersByTimeAsync(0);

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

describe('ChatSession prompt and cancel', () => {
  it('sends a bare prompt with no _meta when there is no send context', async () => {
    await session.attach(client);

    await session.prompt('Run the tests', {});

    expect(client.prompt).toHaveBeenCalledWith('chat_1', 'Run the tests', {});
  });

  it('puts attachment ids and the slash command under the mainframe namespace', async () => {
    await session.attach(client);

    await session.prompt('/review HEAD~1', {
      attachmentIds: ['att_01HZY3A'],
      command: { name: 'review', source: 'project', args: 'HEAD~1' },
    });

    expect(client.prompt).toHaveBeenCalledWith('chat_1', '/review HEAD~1', {
      _meta: {
        '_mainframe.dev': {
          attachmentIds: ['att_01HZY3A'],
          command: { name: 'review', source: 'project', args: 'HEAD~1' },
        },
      },
    });
  });

  it('reports a prompt accepted immediately as not queued', async () => {
    await session.attach(client);
    client.prompt.mockResolvedValue({});

    await expect(session.prompt('hi', {})).resolves.toEqual({ queued: false });
  });

  it('reports a prompt the daemon queued as queued', async () => {
    await session.attach(client);
    client.prompt.mockResolvedValue({ _meta: { '_mainframe.dev': { position: 2 } } });

    await expect(session.prompt('hi', {})).resolves.toEqual({ queued: true });
  });

  it('cancels the running turn on the client', async () => {
    await session.attach(client);

    session.cancel();

    expect(client.cancel).toHaveBeenCalledWith('chat_1');
  });

  it('refuses to prompt before an attach has bound a client', async () => {
    await expect(session.prompt('hi', {})).rejects.toThrow('[acp] chat session not attached');
  });
});

describe('ChatSession detach', () => {
  it('tells the daemon it is leaving and stops listening', async () => {
    await session.attach(client);
    client.emitQueueState('chat_1', []);
    sink.setMessages.mockClear();

    session.detach();

    expect(client.detach).toHaveBeenCalledWith('chat_1');
    expect(session.isSubscribed).toBe(false);
    expect(client.listenerCount).toBe(0);

    client.emitUpdate('chat_1', agentMessage('msg_1', 'after detach', 'dmsg_1'));
    await tick();
    expect(sink.setMessages).not.toHaveBeenCalled();
  });

  it('is a no-op when the session was never attached', () => {
    session.detach();

    expect(client.detach).not.toHaveBeenCalled();
  });

  it('keeps the client bound for a late gate answer', async () => {
    await session.attach(client);

    session.detach();
    session.cancel();

    expect(client.cancel).toHaveBeenCalledWith('chat_1');
  });

  it('dispose() detaches and unbinds the client', async () => {
    await session.attach(client);

    session.dispose();

    expect(client.detach).toHaveBeenCalledWith('chat_1');
    expect(() => session.cancel()).toThrow('[acp] chat session not attached');
  });
});
