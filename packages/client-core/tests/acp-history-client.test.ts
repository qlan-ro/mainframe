/** History answers: each encoding folds into `updates` (and `turnRows`), and one unusable batch fails the answer whole. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  requestHistoryAround,
  requestHistoryPage,
  requestHistorySearch,
  requestSubagentExport,
} from '../src/acp-history-client';
import type { RpcConnection } from '../src/acp-rpc-connection';
import { runtime } from './runtime';
import { base64Batch } from './synthetic-history';

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

/** Rejects when `accept` throws, as `RpcConnection` does. */
function answering(result: unknown) {
  const sendRequest = vi.fn(async (_method: string, _params: unknown, accept?: (raw: unknown) => void) => {
    accept?.(result);
    return result;
  });
  return { sendRequest, runtime } as unknown as RpcConnection & { sendRequest: typeof sendRequest };
}

const around = (encoding: object) =>
  requestHistoryAround(answering({ hasBefore: true, hasAfter: false, ...encoding }), { sessionId: 's', itemId: 'b1' });
async function page(encoding: object, apply = vi.fn()) {
  await requestHistoryPage(answering({ hasMore: true, ...encoding }), { sessionId: 's', before: 'x' }, apply);
  return apply.mock.calls[0]![0];
}

const item = (id: string) => ({ sessionUpdate: 'agent_message', messageId: id, content: [{ type: 'text', text: id }] });
const [a1, b1, b2] = [item('a1'), item('b1'), item('b2')];
const FUTURE = { sessionUpdate: 'who_knows', payload: 1 };
const ENDED = { phase: 'ended', needsYou: false };
const infos = [
  { turnId: 'turn:a', origin: 'prompt', state: ENDED, itemsBefore: 2 },
  { turnId: 'turn:b', origin: 'prompt', state: ENDED, itemsAfter: 1 },
];
const rows = [
  { ...infos[0], items: [a1] },
  { ...infos[1], items: [b1, b2] },
];

it.each([
  ['base64 batches', { batches: [base64Batch([a1, b1], 's'), base64Batch([b2], 's')] }, undefined],
  [
    'binary frames',
    {
      inflatedBatches: [
        { count: 2, updates: [a1, b1] },
        { count: 1, updates: [b2] },
      ],
    },
    undefined,
  ],
  ['rows', { rows }, infos],
  ['base64 row batches', { rowBatches: [base64Batch(rows, 's')] }, infos],
  ['binary row frames', { rowFrames: true, inflatedBatches: [{ count: 2, updates: rows }] }, infos],
])('%s become the items in order, for a page and for a window', async (_name, encoding, turnRows) => {
  for (const answer of [await page(encoding), await around(encoding)]) {
    expect(answer.updates).toEqual([a1, b1, b2]);
    expect(answer.turnRows).toEqual(turnRows);
  }
});

it.each([
  ['base64 batches', { batches: [base64Batch([a1, FUTURE, b1, b2], 's')] }],
  ['binary frames', { inflatedBatches: [{ count: 4, updates: [a1, FUTURE, b1, b2] }] }],
  ['rows', { rows: [{ ...infos[0], items: [a1, FUTURE] }, rows[1]] }],
])('%s leave out a future update type and keep the rest', async (_name, encoding) => {
  for (const answer of [await page(encoding), await around(encoding)]) expect(answer.updates).toEqual([a1, b1, b2]);
});

it.each([
  ['a malformed update', { inflatedBatches: [{ count: 2, updates: [a1, { ...b1, messageId: 7 }] }] }, /batch/],
  ['fewer updates than counted', { inflatedBatches: [{ count: 2, updates: [a1] }] }, /batch/],
  ['another session’s batch', { batches: [base64Batch([a1], 'other')] }, /batch/],
  ['another session’s rows', { rowBatches: [base64Batch(rows, 'other')] }, /batch/],
  [
    'a malformed row beside the counted ones',
    { rowFrames: true, inflatedBatches: [{ count: 2, updates: [...rows, { turnId: 'turn:c' }] }] },
    /batch/,
  ],
  ['two encodings', { updates: [], inflatedBatches: [] }, /two update encodings/],
])('%s fails the whole answer', async (_name, encoding, reason) => {
  const apply = vi.fn();
  await expect(page(encoding, apply)).rejects.toThrow(reason);
  expect(apply).not.toHaveBeenCalled();
  await expect(around(encoding)).rejects.toThrow(reason);
});

it.each<[string, object, object, (connection: RpcConnection) => Promise<unknown>, unknown?]>([
  [
    'subagent_history_page',
    { sessionId: 'parent', agentId: 'call', before: 'cursor', untilItemId: 'target' },
    { hasMore: true, floorItemId: 'child-floor', updates: [] },
    (connection) =>
      new Promise((resolve) => {
        const params = { sessionId: 'parent', agentId: 'call', before: 'cursor', untilItemId: 'target' };
        void requestHistoryPage(connection, params, resolve);
      }),
  ],
  [
    'history_around',
    { sessionId: 'parent', itemId: 'call', before: 0, after: 0 },
    { hasBefore: true, hasAfter: false, targetItemId: 'item', updates: [] },
    (connection) => requestHistoryAround(connection, { sessionId: 'parent', itemId: 'call', before: 0, after: 0 }),
  ],
  [
    'history_search',
    { sessionId: 'parent', query: 'needle' },
    {
      total: 1,
      matches: [
        {
          containerId: 'parent',
          itemId: 'parent-text',
          occurrence: 0,
          role: 'user',
          timestamp: '2026-07-04T09:12:00Z',
        },
      ],
    },
    (connection) => requestHistorySearch(connection, 'parent', 'needle'),
  ],
  [
    'subagent_history_export',
    { sessionId: 'parent', agentId: 'call' },
    { markdown: '# Child\n\nSaved prose\n' },
    (connection) => requestSubagentExport(connection, { sessionId: 'parent', agentId: 'call' }),
    '# Child\n\nSaved prose\n',
  ],
])('%s is asked for by name and its answer returned', async (method, params, answer, request, result = answer) => {
  const connection = answering(answer);
  await expect(request(connection)).resolves.toEqual(result);
  expect(connection.sendRequest.mock.calls[0]!.slice(0, 2)).toEqual([`_mainframe.dev/${method}`, params]);
});
