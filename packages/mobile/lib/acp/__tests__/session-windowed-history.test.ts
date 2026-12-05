import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import type { HistoryPage } from '../history-client';
import { ChatSession } from '../session';
import { FakeSessionClient, agentMessage, fakeSink, idle, replayReply } from './session-kit';

const WINDOWED = {
  replayComplete: true,
  itemCreationMarkers: true,
  revisionCursors: true,
  windowedHistory: true,
  historySearch: true,
};

/** A creation-marked message, the only shape a windowed daemon sends. */
const created = (id: string, text = id): SessionUpdate => ({
  sessionUpdate: 'agent_message',
  messageId: id,
  content: [{ type: 'text', text }],
  _meta: { '_mainframe.dev': { created: true, timestamp: '2026-09-01T10:00:00.000Z' } },
});

const windowReply = (itemCount: number, history: { hasMore: boolean; floorItemId?: string }, fullReplay = true) => ({
  _meta: {
    '_mainframe.dev': { itemCount, fullReplay, cursor: { epoch: 'e1', revision: 5 }, history },
  },
});

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

const published = () => sink.publishTranscript.mock.lastCall![0];
const ids = () => sink.setMessages.mock.lastCall![0].map((m: { id: string }) => m.id);

/** Attach to a windowed daemon whose newest window holds C and D, with older history behind floor C. */
async function attachWindow(history = { hasMore: true, floorItemId: 'C' }): Promise<void> {
  client.resume.mockResolvedValue(windowReply(2, history));
  await session.attach(client);
  client.emitUpdate('chat', created('C'));
  client.emitUpdate('chat', created('D'));
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat');
}

const answerPage = (page: Partial<HistoryPage>) =>
  client.historyPage.mockImplementation(async (_params, apply) => {
    apply({ hasMore: false, updates: [], ...page } as HistoryPage);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  client = new FakeSessionClient();
  client.mainframeCapabilities = { ...WINDOWED };
  sink = fakeSink();
  session = new ChatSession('chat', sink);
});
afterEach(() => {
  session.detach();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('opening a chat', () => {
  it('asks for the newest 40 containers and publishes the history the daemon reports', async () => {
    await attachWindow();
    expect(client.resume.mock.calls[0]![4]).toEqual({ containers: 40, items: 80 });
    expect(published().history).toEqual({ hasMore: true, floorItemId: 'C' });
    expect(ids()).toEqual(['C', 'D']);
  });

  it('keeps the floor on a revision resume so the daemon replays only changes at or after it', async () => {
    await attachWindow();
    client.resume.mockResolvedValue(windowReply(1, { hasMore: true, floorItemId: 'C' }, false));
    await session.attach(client);
    expect(client.cursor(1)).toEqual({ type: 'revision', epoch: 'e1', revision: 5 });
    expect(client.resume.mock.calls[1]![4]).toEqual({ floorItemId: 'C', items: 80 });
  });

  it('treats a chat that fits one window as fully held', async () => {
    await attachWindow({ hasMore: false, floorItemId: 'C' });
    expect(published().history).toEqual({ hasMore: false, floorItemId: 'C' });
    await expect(session.loadOlder()).resolves.toBe(false);
    expect(client.historyPage).not.toHaveBeenCalled();
  });

  it('does not publish history from an aborted replay', async () => {
    await attachWindow();
    client.resume.mockResolvedValue(windowReply(1, { hasMore: false, floorItemId: 'Z' }));
    await session.attach(client);
    client.emitReplayComplete('chat', true);
    await vi.advanceTimersByTimeAsync(0);
    expect(published().history).toEqual({ hasMore: true, floorItemId: 'C' });
  });

  it('returns to the newest window when a full replay replaces the transcript', async () => {
    await attachWindow();
    answerPage({ updates: [created('B')], hasMore: true, floorItemId: 'B' });
    await session.loadOlder();
    client.resume.mockResolvedValue(windowReply(2, { hasMore: true, floorItemId: 'D' }));
    client.emitResync('chat');
    await vi.advanceTimersByTimeAsync(0);
    client.emitUpdate('chat', created('D'));
    client.emitUpdate('chat', created('E'));
    client.emitReplayComplete('chat');
    expect(ids()).toEqual(['D', 'E']);
    expect(published().history).toEqual({ hasMore: true, floorItemId: 'D' });
  });
});

describe('loading older pages', () => {
  it('prepends a page ahead of the held messages and moves the floor', async () => {
    await attachWindow();
    answerPage({ updates: [created('A'), created('B')], hasMore: false, floorItemId: 'A' });
    await expect(session.loadOlder()).resolves.toBe(true);
    expect(client.historyPage.mock.calls[0]![0]).toEqual({ sessionId: 'chat', before: 'C', containers: 40, items: 80 });
    expect(ids()).toEqual(['A', 'B', 'C', 'D']);
    expect(published().history).toEqual({ hasMore: false, floorItemId: 'A' });
  });

  it('keeps stamping prepended messages no later than the oldest held one', async () => {
    await attachWindow();
    const bare = (id: string): SessionUpdate => ({
      sessionUpdate: 'agent_message',
      messageId: id,
      content: [{ type: 'text', text: id }],
      _meta: { '_mainframe.dev': { created: true } },
    });
    answerPage({ updates: [bare('A')], hasMore: false, floorItemId: 'A' });
    await session.loadOlder();
    const messages = sink.setMessages.mock.lastCall![0] as Array<{ id: string; timestamp: string }>;
    expect(messages.map((m) => [m.id, m.timestamp])).toEqual([
      ['A', '2026-09-01T10:00:00.000Z'],
      ['C', '2026-09-01T10:00:00.000Z'],
      ['D', '2026-09-01T10:00:00.000Z'],
    ]);
  });

  it('reports loading, then idle, around the request', async () => {
    await attachWindow();
    answerPage({ updates: [created('B')], hasMore: true, floorItemId: 'B' });
    await session.loadOlder();
    const views = sink.setHistory.mock.calls.map(([view]) => view);
    expect(views[0]).toMatchObject({ hasMore: true, floorItemId: 'C', loading: true });
    expect(views.at(-1)).toMatchObject({ hasMore: true, floorItemId: 'B', loading: false });
  });

  it('loads through to a target item in one request', async () => {
    await attachWindow();
    answerPage({ updates: [created('A'), created('B')], hasMore: false, floorItemId: 'A' });
    await expect(session.loadOlder('A')).resolves.toBe(true);
    expect(client.historyPage.mock.calls[0]![0]).toEqual({
      sessionId: 'chat',
      before: 'C',
      containers: 40,
      items: 80,
      untilItemId: 'A',
    });
  });

  it('answers a target that is already held without a request', async () => {
    await attachWindow();
    await expect(session.loadOlder('D')).resolves.toBe(true);
    expect(client.historyPage).not.toHaveBeenCalled();
  });

  it('reports a load-through target the page did not contain', async () => {
    await attachWindow();
    answerPage({ updates: [created('B')], hasMore: true, floorItemId: 'B' });
    await expect(session.loadOlder('A')).resolves.toBe(false);
  });

  it('runs one request at a time', async () => {
    await attachWindow();
    let finish!: () => void;
    client.historyPage.mockImplementation(
      (_params, apply) =>
        new Promise<void>((resolve) => {
          finish = () => {
            apply({ hasMore: false, floorItemId: 'B', updates: [created('B')] } as HistoryPage);
            resolve();
          };
        }),
    );
    const first = session.loadOlder();
    const second = session.loadOlder();
    finish();
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(false);
    expect(client.historyPage).toHaveBeenCalledTimes(1);
  });

  it('retries once with the re-read floor after a stale answer', async () => {
    await attachWindow();
    let calls = 0;
    client.historyPage.mockImplementation(async (_params, apply) => {
      calls += 1;
      apply(
        calls === 1
          ? ({ stale: true, hasMore: true, floorItemId: 'C', updates: [] } as HistoryPage)
          : ({ hasMore: false, floorItemId: 'B', updates: [created('B')] } as HistoryPage),
      );
    });
    await expect(session.loadOlder()).resolves.toBe(true);
    expect(client.historyPage).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(['B', 'C', 'D']);
  });

  it('gives up after a second stale answer and leaves the transcript alone', async () => {
    await attachWindow();
    answerPage({ stale: true, hasMore: true, floorItemId: 'C' });
    await expect(session.loadOlder()).resolves.toBe(false);
    expect(client.historyPage).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(['C', 'D']);
  });

  it('surfaces a failed request and recovers on the next one', async () => {
    await attachWindow();
    client.historyPage.mockRejectedValueOnce(new Error('offline'));
    await expect(session.loadOlder()).rejects.toThrow('offline');
    expect(sink.setHistory.mock.calls.at(-1)![0]).toMatchObject({ loading: false, error: 'offline' });
    answerPage({ updates: [created('B')], hasMore: false, floorItemId: 'B' });
    await expect(session.loadOlder()).resolves.toBe(true);
  });

  it('leaves the transcript untouched when a page names an item it never created', async () => {
    await attachWindow();
    answerPage({
      updates: [{ sessionUpdate: 'agent_message_chunk', messageId: 'ghost', content: { type: 'text', text: 'x' } }],
      hasMore: false,
      floorItemId: 'ghost',
    });
    await expect(session.loadOlder()).rejects.toThrow('Incomplete history page');
    expect(ids()).toEqual(['C', 'D']);
    expect(published().history).toEqual({ hasMore: true, floorItemId: 'C' });
  });

  it('does not duplicate a message the page repeats', async () => {
    await attachWindow();
    answerPage({ updates: [created('B'), created('C', 'older copy')], hasMore: false, floorItemId: 'B' });
    await session.loadOlder();
    expect(ids()).toEqual(['B', 'C', 'D']);
  });
});

describe('a page whose transcript moved on', () => {
  async function pendingPage() {
    await attachWindow();
    let finish!: () => void;
    client.historyPage.mockImplementation(
      (_params, apply) =>
        new Promise<void>((resolve) => {
          finish = () => {
            apply({ hasMore: false, floorItemId: 'B', updates: [created('B')] } as HistoryPage);
            resolve();
          };
        }),
    );
    return { load: session.loadOlder(), finish: () => finish() };
  }

  it('is dropped when a resume started after the request', async () => {
    const { load, finish } = await pendingPage();
    client.resume.mockResolvedValue(windowReply(1, { hasMore: true, floorItemId: 'C' }, false));
    await session.attach(client);
    finish();
    await expect(load).resolves.toBe(false);
    expect(ids()).toEqual(['C', 'D']);
  });

  it('is dropped when the transcript was cleared', async () => {
    const { load, finish } = await pendingPage();
    client.emitTranscriptCleared('chat');
    finish();
    await expect(load).resolves.toBe(false);
    expect(ids()).not.toContain('B');
  });

  it('is dropped after detach', async () => {
    const { load, finish } = await pendingPage();
    session.detach();
    finish();
    await expect(load).resolves.toBe(false);
  });

  it('is dropped when the connection was replaced', async () => {
    const { load, finish } = await pendingPage();
    client.replaceConnection();
    client.emitGap();
    finish();
    await expect(load).resolves.toBe(false);
    expect(ids()).toEqual(['C', 'D']);
  });
});

describe('searching the whole chat', () => {
  it('delegates to the daemon when it advertises search', async () => {
    await attachWindow();
    client.historySearch.mockResolvedValue({
      total: 2,
      matches: [{ containerId: 'A', itemId: 'A', occurrence: 0 }],
    });
    expect(session.canSearchHistory).toBe(true);
    await expect(session.searchHistory('needle')).resolves.toMatchObject({ total: 2 });
    expect(client.historySearch).toHaveBeenCalledWith('chat', 'needle');
  });

  it('is unavailable without the capability', async () => {
    client.mainframeCapabilities = { ...WINDOWED, historySearch: undefined };
    await attachWindow();
    expect(session.canSearchHistory).toBe(false);
    await expect(session.searchHistory('needle')).rejects.toThrow('History search unavailable');
  });
});

describe('against a daemon without windowed history', () => {
  it.each([
    ['no windowedHistory', { ...WINDOWED, windowedHistory: undefined }],
    ['no revisionCursors', { ...WINDOWED, revisionCursors: undefined }],
    ['no replayComplete', { ...WINDOWED, replayComplete: undefined }],
    ['no itemCreationMarkers', { ...WINDOWED, itemCreationMarkers: undefined }],
  ])('sends no window and holds the whole transcript with %s', async (_name, caps) => {
    client.mainframeCapabilities = caps;
    client.resume.mockResolvedValue(replayReply(1, true, { epoch: 'e1', revision: 1 }));
    await session.attach(client);
    client.emitUpdate('chat', created('A'));
    client.emitUpdate('chat', idle());
    client.emitReplayComplete('chat');
    client.emitQueueState('chat', []);
    expect(client.resume.mock.calls[0]).toHaveLength(4);
    expect(published().history).toEqual({ hasMore: false });
    await expect(session.loadOlder()).resolves.toBe(false);
  });

  it('ignores a history meta from a connection that never opted in', async () => {
    client.mainframeCapabilities = { replayComplete: true };
    client.resume.mockResolvedValue(windowReply(1, { hasMore: true, floorItemId: 'A' }));
    await session.attach(client);
    client.emitUpdate('chat', agentMessage('A', 'a'));
    client.emitReplayComplete('chat');
    expect(published().history).toEqual({ hasMore: false });
  });
});
