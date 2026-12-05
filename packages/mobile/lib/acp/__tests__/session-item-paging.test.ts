import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DisplayContent, SessionUpdate } from '@qlan-ro/mainframe-types';
import type { HistoryPage } from '../history-client';
import { ChatSession } from '../session';
import { FakeSessionClient, fakeSink, idle } from './session-kit';

const WINDOWED = {
  replayComplete: true,
  itemCreationMarkers: true,
  revisionCursors: true,
  windowedHistory: true,
  historySearch: true,
};

const NS = '_mainframe.dev';

/** A creation-marked prose item of a container; `parent` makes it a subagent child. */
const prose = (id: string, containerId: string, parent?: string): SessionUpdate => ({
  sessionUpdate: 'agent_message',
  messageId: id,
  content: [{ type: 'text', text: id }],
  _meta: {
    [NS]: {
      created: true,
      containerId,
      timestamp: '2026-09-01T10:00:00.000Z',
      ...(parent ? { parentToolCallId: parent } : {}),
    },
  },
});

/** A creation-marked tool call; a `subagent` one is the Task card its children hang off. */
const tool = (id: string, containerId: string, options: { parent?: string; subagent?: boolean; text?: string } = {}) =>
  ({
    sessionUpdate: 'tool_call_update',
    toolCallId: id,
    title: options.subagent ? 'Task' : 'Read',
    kind: 'read',
    status: 'completed',
    rawInput: {},
    content: options.text ? [{ type: 'content', content: { type: 'text', text: options.text } }] : [],
    _meta: {
      [NS]: {
        created: true,
        containerId,
        timestamp: '2026-09-01T10:00:00.000Z',
        ...(options.parent ? { parentToolCallId: options.parent } : {}),
        ...(options.subagent ? { subagent: true } : {}),
      },
    },
  }) as SessionUpdate;

const reply = (itemCount: number, history: Record<string, unknown>, fullReplay = true) => ({
  _meta: { [NS]: { itemCount, fullReplay, cursor: { epoch: 'e1', revision: 5 }, history } },
});

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;

type Message = { id: string; content: DisplayContent[] };
const messages = () => sink.setMessages.mock.lastCall![0] as Message[];
const published = () => sink.publishTranscript.mock.lastCall![0];
const callIds = (content: DisplayContent[]): string[] =>
  content.flatMap((block) => {
    if (block.type === 'text') return [block.text];
    if (block.type === 'tool_call') return [block.id];
    if (block.type === 'tool_group') return callIds(block.calls);
    if (block.type === 'task_group') return [`task:${block.agentId}`, ...callIds(block.calls)];
    return [];
  });
const outline = () => messages().map((message) => [message.id, ...callIds(message.content)]);

/** Attach to a daemon whose newest window starts inside a container: the held suffix is `held`. */
async function attach(history: Record<string, unknown>, held: SessionUpdate[]): Promise<void> {
  client.resume.mockResolvedValue(reply(held.length, history));
  await session.attach(client);
  for (const update of held) client.emitUpdate('chat', update);
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat');
}

const answer = (page: Partial<HistoryPage>) =>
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

describe('a floor inside a partially loaded container', () => {
  it('shows the loaded suffix and offers earlier items of the same container', async () => {
    await attach({ hasMore: true, floorItemId: 'p3', contextItemIds: [] }, [prose('p3', 'turn'), prose('p4', 'turn')]);
    expect(outline()).toEqual([['turn', 'p3', 'p4']]);
    expect(published().history).toEqual({ hasMore: true, floorItemId: 'p3', contextItemIds: [] });
  });

  it('extends that container with an earlier page and keeps the suffix, in order', async () => {
    await attach({ hasMore: true, floorItemId: 'p3' }, [prose('p3', 'turn'), prose('p4', 'turn')]);
    answer({ hasMore: false, floorItemId: 'p1', updates: [prose('p1', 'turn'), prose('p2', 'turn')] });
    await expect(session.loadOlder()).resolves.toBe(true);
    expect(client.historyPage.mock.calls[0]![0]).toEqual({
      sessionId: 'chat',
      before: 'p3',
      containers: 40,
      items: 80,
    });
    expect(outline()).toEqual([['turn', 'p1', 'p2', 'p3', 'p4']]);
    expect(published().history).toEqual({ hasMore: false, floorItemId: 'p1' });
  });

  it('keeps paging: a container page and an item page chain through the same container', async () => {
    await attach({ hasMore: true, floorItemId: 'p5' }, [prose('p5', 'turn')]);
    answer({ hasMore: true, floorItemId: 'p3', updates: [prose('p3', 'turn'), prose('p4', 'turn')] });
    await session.loadOlder();
    answer({
      hasMore: true,
      floorItemId: 'o1',
      updates: [prose('o1', 'older'), prose('p1', 'turn'), prose('p2', 'turn')],
    });
    await session.loadOlder();
    expect(client.historyPage.mock.calls[1]![0]).toMatchObject({ before: 'p3' });
    expect(outline()).toEqual([
      ['older', 'o1'],
      ['turn', 'p1', 'p2', 'p3', 'p4', 'p5'],
    ]);
  });

  it('does not duplicate the parent task card a page repeats as context', async () => {
    const held = [
      tool('task', 'turn', { subagent: true, text: 'current result' }),
      tool('c3', 'turn', { parent: 'task' }),
      tool('c4', 'turn', { parent: 'task' }),
    ];
    // The daemon sent the card as context ahead of the floor child.
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, held);
    expect(outline()).toEqual([['turn', 'task:task', 'c3', 'c4']]);

    answer({
      hasMore: false,
      floorItemId: 'c1',
      contextItemIds: ['task'],
      updates: [
        tool('task', 'turn', { subagent: true, text: 'stale result' }),
        tool('c1', 'turn', { parent: 'task' }),
        tool('c2', 'turn', { parent: 'task' }),
      ],
    });
    await expect(session.loadOlder()).resolves.toBe(true);

    expect(outline()).toEqual([['turn', 'task:task', 'c1', 'c2', 'c3', 'c4']]);
    const card = messages()[0]!.content[0] as Extract<DisplayContent, { type: 'task_group' }>;
    expect(card.result?.content).toBe('current result');
  });

  it('keeps a shared task card ahead of the children a page adds, as context for the new floor', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, [
      tool('task', 'turn', { subagent: true }),
      tool('c3', 'turn', { parent: 'task' }),
    ]);
    answer({
      hasMore: true,
      floorItemId: 'c2',
      contextItemIds: ['task'],
      updates: [tool('task', 'turn', { subagent: true }), tool('c2', 'turn', { parent: 'task' })],
    });
    await session.loadOlder();
    expect(session.isHistoryContext('task')).toBe(true);
    expect(session.isHistoryContext('c2')).toBe(false);
    expect(outline()).toEqual([['turn', 'task:task', 'c2', 'c3']]);
  });

  it('places an earlier sibling turn ahead of a shared task card', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, [
      tool('task', 'turn', { subagent: true }),
      tool('c3', 'turn', { parent: 'task' }),
    ]);
    answer({
      hasMore: true,
      floorItemId: 'older',
      contextItemIds: [],
      updates: [
        prose('older', 'before'),
        tool('task', 'turn', { subagent: true }),
        tool('c2', 'turn', { parent: 'task' }),
      ],
    });
    await session.loadOlder();
    expect(outline()).toEqual([
      ['before', 'older'],
      ['turn', 'task:task', 'c2', 'c3'],
    ]);
  });
});

describe('context items', () => {
  const heldTask = [tool('task', 'turn', { subagent: true }), tool('c3', 'turn', { parent: 'task' })];

  it('treats a task card held only as context as not loaded, and loads through it', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, heldTask);
    expect(session.isHistoryContext('task')).toBe(true);
    expect(session.isHistoryContext('c3')).toBe(false);
    answer({
      hasMore: false,
      floorItemId: 'task',
      contextItemIds: [],
      updates: [tool('c1', 'turn', { parent: 'task' }), tool('c2', 'turn', { parent: 'task' })],
    });
    await expect(session.loadOlder('task')).resolves.toBe(true);
    expect(client.historyPage.mock.calls[0]![0]).toMatchObject({ before: 'c3', untilItemId: 'task' });
    expect(session.isHistoryContext('task')).toBe(false);
  });

  it('is not context once nothing earlier is left', async () => {
    await attach({ hasMore: false, floorItemId: 'c3', contextItemIds: ['task'] }, heldTask);
    expect(session.isHistoryContext('task')).toBe(false);
  });

  it('round-trips the daemon context with the floor on a revision resume', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, heldTask);
    client.resume.mockResolvedValue(reply(1, { hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, false));
    await session.attach(client);
    expect(client.resume.mock.calls[1]![4]).toEqual({ floorItemId: 'c3', contextItemIds: ['task'], items: 80 });
  });

  it('keeps the context when a page leaves the floor alone', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, heldTask);
    answer({ hasMore: false, floorItemId: 'c3' });
    await session.loadOlder();
    client.resume.mockResolvedValue(reply(1, { hasMore: false, floorItemId: 'c3' }, false));
    await session.attach(client);
    expect(client.resume.mock.calls[1]![4]).toEqual({ floorItemId: 'c3', contextItemIds: ['task'], items: 80 });
  });

  it('takes the context a page returns for the floor it moved to', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, heldTask);
    answer({
      hasMore: true,
      floorItemId: 'o1',
      contextItemIds: ['other-task'],
      updates: [tool('other-task', 'before', { subagent: true }), tool('o1', 'before', { parent: 'other-task' })],
    });
    await session.loadOlder();
    expect(published().history).toEqual({ hasMore: true, floorItemId: 'o1', contextItemIds: ['other-task'] });
    client.resume.mockResolvedValue(
      reply(1, { hasMore: true, floorItemId: 'o1', contextItemIds: ['other-task'] }, false),
    );
    await session.attach(client);
    expect(client.resume.mock.calls[1]![4]).toEqual({ floorItemId: 'o1', contextItemIds: ['other-task'], items: 80 });
  });

  it('drops the previous context when a page moves the floor and reports none', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, heldTask);
    answer({ hasMore: true, floorItemId: 'o1', updates: [prose('o1', 'before')] });
    await session.loadOlder();
    client.resume.mockResolvedValue(reply(1, { hasMore: true, floorItemId: 'o1' }, false));
    await session.attach(client);
    expect(client.resume.mock.calls[1]![4]).toEqual({ floorItemId: 'o1', items: 80 });
  });

  it('restores the daemon-ordered range after a full replay reports new context', async () => {
    await attach({ hasMore: true, floorItemId: 'c3', contextItemIds: ['task'] }, heldTask);
    client.resume.mockResolvedValue(reply(3, { hasMore: true, floorItemId: 'c2', contextItemIds: ['task'] }));
    client.emitResync('chat');
    await vi.advanceTimersByTimeAsync(0);
    for (const update of [
      tool('task', 'turn', { subagent: true }),
      tool('c2', 'turn', { parent: 'task' }),
      tool('c3', 'turn', { parent: 'task' }),
    ]) {
      client.emitUpdate('chat', update);
    }
    client.emitReplayComplete('chat');
    expect(outline()).toEqual([['turn', 'task:task', 'c2', 'c3']]);
    expect(published().history).toEqual({ hasMore: true, floorItemId: 'c2', contextItemIds: ['task'] });
  });
});

describe('finding an item inside a partially loaded turn', () => {
  const suffix = [prose('p3', 'turn'), prose('p4', 'turn')];

  it('requests the page down to an item of a container that is already shown', async () => {
    await attach({ hasMore: true, floorItemId: 'p3' }, suffix);
    answer({ hasMore: false, floorItemId: 'p1', updates: [prose('p1', 'turn'), prose('p2', 'turn')] });
    await expect(session.loadOlder('p1')).resolves.toBe(true);
    expect(client.historyPage.mock.calls[0]![0]).toEqual({
      sessionId: 'chat',
      before: 'p3',
      containers: 40,
      items: 80,
      untilItemId: 'p1',
    });
    expect(outline()).toEqual([['turn', 'p1', 'p2', 'p3', 'p4']]);
  });

  it('answers an item of the loaded suffix without a request', async () => {
    await attach({ hasMore: true, floorItemId: 'p3' }, suffix);
    await expect(session.loadOlder('p4')).resolves.toBe(true);
    await expect(session.loadOlder('p3')).resolves.toBe(true);
    expect(client.historyPage).not.toHaveBeenCalled();
  });

  it('reports false when the page did not reach the item', async () => {
    await attach({ hasMore: true, floorItemId: 'p3' }, suffix);
    answer({ hasMore: true, floorItemId: 'p2', updates: [prose('p2', 'turn')] });
    await expect(session.loadOlder('p1')).resolves.toBe(false);
  });
});

describe('against a daemon that ignores item paging', () => {
  it('pages whole containers and never round-trips context', async () => {
    await attach({ hasMore: true, floorItemId: 'C' }, [prose('C', 'C'), prose('D', 'D')]);
    expect(client.resume.mock.calls[0]![4]).toEqual({ containers: 40, items: 80 });
    answer({ hasMore: false, floorItemId: 'B', updates: [prose('B', 'B')] });
    await expect(session.loadOlder()).resolves.toBe(true);
    expect(outline()).toEqual([
      ['B', 'B'],
      ['C', 'C'],
      ['D', 'D'],
    ]);
    expect(published().history).toEqual({ hasMore: false, floorItemId: 'B' });

    client.resume.mockResolvedValue(reply(1, { hasMore: false, floorItemId: 'B' }, false));
    await session.attach(client);
    expect(client.resume.mock.calls[1]![4]).toEqual({ floorItemId: 'B', items: 80 });
  });

  it('finds an item by loading down to its container as before', async () => {
    await attach({ hasMore: true, floorItemId: 'C' }, [prose('C', 'C'), prose('D', 'D')]);
    answer({ hasMore: false, floorItemId: 'A', updates: [prose('A', 'A'), prose('B', 'B')] });
    await expect(session.loadOlder('A')).resolves.toBe(true);
    expect(outline().map(([id]) => id)).toEqual(['A', 'B', 'C', 'D']);
  });
});
