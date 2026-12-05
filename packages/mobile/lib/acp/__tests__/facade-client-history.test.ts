import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush } from './fake-socket';
import { encodeBatch, replayConnected } from './facade-kit';

const WINDOWED = { revisionCursors: true, windowedHistory: true, historySearch: true };

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

const created = (id: string) => ({
  sessionUpdate: 'agent_message',
  messageId: id,
  content: [{ type: 'text', text: id }],
  _meta: { '_mainframe.dev': { created: true } },
});

const lastRequest = (socket: { sent: Record<string, unknown>[] }) => socket.sent.at(-1) as Record<string, unknown>;

describe('resume window meta', () => {
  it('sends the window when the daemon advertises every prerequisite', async () => {
    const { client, socket } = await replayConnected(true, WINDOWED);
    void client.resume('chat', '', { type: 'start' }, undefined, { containers: 40 }).catch(() => {});
    expect((lastRequest(socket).params as { _meta: unknown })._meta).toEqual({
      '_mainframe.dev': { window: { containers: 40 } },
    });
    client.disconnect();
  });

  it('sends the item budget and the round-tripped context with a revision window', async () => {
    const { client, socket } = await replayConnected(true, WINDOWED);
    const window = { floorItemId: 'C', contextItemIds: ['task'], items: 80 };
    void client.resume('chat', '', { type: 'revision', epoch: 'e', revision: 1 }, undefined, window).catch(() => {});
    expect((lastRequest(socket).params as { _meta: unknown })._meta).toEqual({ '_mainframe.dev': { window } });
    client.disconnect();
  });

  it.each([
    ['windowedHistory', { ...WINDOWED, windowedHistory: undefined }],
    ['revisionCursors', { ...WINDOWED, revisionCursors: undefined }],
    ['itemCreationMarkers', { ...WINDOWED, itemCreationMarkers: false }],
  ])('sends the exact legacy request without %s', async (_name, caps) => {
    const { client, socket } = await replayConnected(true, caps);
    void client.resume('chat', '', { type: 'start' }, undefined, { containers: 40 }).catch(() => {});
    expect(lastRequest(socket).params).toEqual({ sessionId: 'chat', cwd: '', replayFrom: { type: 'start' } });
    client.disconnect();
  });

  it('sends the exact legacy request without replay completion', async () => {
    const { client, socket } = await replayConnected(false, WINDOWED);
    void client.resume('chat', '', { type: 'start' }, undefined, { containers: 40 }).catch(() => {});
    expect(lastRequest(socket).params).toEqual({ sessionId: 'chat', cwd: '', replayFrom: { type: 'start' } });
    client.disconnect();
  });

  it('sends no window meta when the caller supplies none', async () => {
    const { client, socket } = await replayConnected(true, WINDOWED);
    void client.resume('chat', '', { type: 'start' }).catch(() => {});
    expect(lastRequest(socket).params).toEqual({ sessionId: 'chat', cwd: '', replayFrom: { type: 'start' } });
    client.disconnect();
  });
});

describe('history_page', () => {
  async function page(result: unknown) {
    const { client, socket } = await replayConnected(true, WINDOWED);
    const applied = vi.fn();
    const request = client.historyPage({ sessionId: 'chat', before: 'C', containers: 40, items: 80 }, applied);
    await flush();
    socket.receive({ jsonrpc: '2.0', id: lastRequest(socket).id, result });
    return { client, socket, applied, request };
  }

  it('applies plain updates inside the reply handler', async () => {
    const { client, socket, applied, request } = await page({
      hasMore: true,
      floorItemId: 'A',
      updates: [created('A'), created('B')],
    });
    await request;
    expect(lastRequest(socket)).toMatchObject({
      method: '_mainframe.dev/history_page',
      params: { sessionId: 'chat', before: 'C', containers: 40, items: 80 },
    });
    expect(applied).toHaveBeenCalledTimes(1);
    expect(applied.mock.calls[0]![0]).toMatchObject({ hasMore: true, floorItemId: 'A' });
    expect(applied.mock.calls[0]![0].updates.map((u: { messageId: string }) => u.messageId)).toEqual(['A', 'B']);
    client.disconnect();
  });

  it('sends the item budget and reads the context ids the daemon returns', async () => {
    const { client, socket, applied, request } = await page({
      hasMore: true,
      floorItemId: 'c1',
      contextItemIds: ['task'],
      updates: [created('c1')],
    });
    await request;
    expect(applied.mock.calls[0]![0]).toMatchObject({ floorItemId: 'c1', contextItemIds: ['task'] });
    expect(lastRequest(socket).params).toMatchObject({ containers: 40, items: 80 });
    client.disconnect();
  });

  it('inflates compressed batches into one ordered update list', async () => {
    const batches = [
      { sessionId: 'chat', encoding: 'deflate+base64', count: 1, data: encodeBatch([created('A')]) },
      { sessionId: 'chat', encoding: 'deflate+base64', count: 2, data: encodeBatch([created('B'), created('C2')]) },
    ];
    const { client, applied, request } = await page({ hasMore: false, floorItemId: 'A', batches });
    await request;
    expect(applied.mock.calls[0]![0].updates.map((u: { messageId: string }) => u.messageId)).toEqual(['A', 'B', 'C2']);
    expect(applied.mock.calls[0]![0].batches).toBeUndefined();
    client.disconnect();
  });

  it('applies a stale marker with no updates', async () => {
    const { client, applied, request } = await page({ stale: true, hasMore: true, floorItemId: 'C' });
    await request;
    expect(applied.mock.calls[0]![0]).toMatchObject({ stale: true, updates: [] });
    client.disconnect();
  });

  it.each([
    ['two encodings', { hasMore: false, updates: [], batches: [] }],
    [
      'an undecodable batch',
      { hasMore: false, batches: [{ sessionId: 'chat', encoding: 'deflate+base64', count: 1, data: btoa('nope') }] },
    ],
    [
      'a batch for another session',
      {
        hasMore: false,
        batches: [{ sessionId: 'other', encoding: 'deflate+base64', count: 1, data: encodeBatch([created('A')]) }],
      },
    ],
    [
      'a batch whose count is wrong',
      {
        hasMore: false,
        batches: [{ sessionId: 'chat', encoding: 'deflate+base64', count: 3, data: encodeBatch([created('A')]) }],
      },
    ],
    ['a malformed result', { updates: [] }],
  ])('rejects %s without applying anything', async (_name, result) => {
    const { client, applied, request } = await page(result);
    await expect(request).rejects.toBeDefined();
    expect(applied).not.toHaveBeenCalled();
    client.disconnect();
  });
});

describe('history_search', () => {
  it('returns the daemon count and matches', async () => {
    const { client, socket } = await replayConnected(true, WINDOWED);
    const search = client.historySearch('chat', 'needle');
    await flush();
    expect(lastRequest(socket)).toMatchObject({
      method: '_mainframe.dev/history_search',
      params: { sessionId: 'chat', query: 'needle' },
    });
    socket.receive({
      jsonrpc: '2.0',
      id: lastRequest(socket).id,
      result: { total: 3, matches: [{ containerId: 'dmsg_1', itemId: 'm1', occurrence: 0 }], truncated: true },
    });
    await expect(search).resolves.toEqual({
      total: 3,
      matches: [{ containerId: 'dmsg_1', itemId: 'm1', occurrence: 0 }],
      truncated: true,
    });
    client.disconnect();
  });

  it('rejects a malformed answer', async () => {
    const { client, socket } = await replayConnected(true, WINDOWED);
    const search = client.historySearch('chat', 'needle');
    await flush();
    socket.receive({ jsonrpc: '2.0', id: lastRequest(socket).id, result: { total: -1, matches: [] } });
    await expect(search).rejects.toBeDefined();
    client.disconnect();
  });
});
