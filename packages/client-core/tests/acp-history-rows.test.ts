import { runtime } from './runtime';
/** History answers as turn rows (todo #467): every encoding flattens into `updates`, with each row's info in `turnRows`. */
import { describe, expect, it, vi } from 'vitest';
import { strToU8, zlibSync } from 'fflate';
import { requestHistoryAround, requestHistoryPage } from '../src/acp-history-client';
import { initializeRequest } from '../src/acp-capability-state';
import type { RpcConnection } from '../src/acp-rpc-connection';

const ENDED = { phase: 'ended', needsYou: false };
const item = (id: string) => ({ sessionUpdate: 'agent_message', messageId: id, content: [{ type: 'text', text: id }] });
const rows = [
  { turnId: 'turn:a', origin: 'prompt', items: [item('a1')], state: ENDED, itemsBefore: 2 },
  { turnId: 'turn:b', origin: 'prompt', items: [item('b1'), item('b2')], state: ENDED, itemsAfter: 1 },
];
const infos = [
  { turnId: 'turn:a', origin: 'prompt', state: ENDED, itemsBefore: 2 },
  { turnId: 'turn:b', origin: 'prompt', state: ENDED, itemsAfter: 1 },
];
const batch = (sessionId: string) => ({
  sessionId,
  encoding: 'deflate+base64',
  count: rows.length,
  data: btoa(String.fromCharCode(...zlibSync(strToU8(JSON.stringify(rows))))),
});

function connectionReturning(result: unknown) {
  const sendRequest = vi.fn((_method: string, _params: unknown, accept?: (raw: unknown) => void) => {
    try {
      accept?.(result);
    } catch (error) {
      return Promise.reject(error);
    }
    return Promise.resolve(result);
  });
  return { sendRequest, runtime } as unknown as RpcConnection;
}

async function page(result: Record<string, unknown>) {
  const accepted = vi.fn();
  await requestHistoryPage(
    connectionReturning({ hasMore: true, ...result }),
    { sessionId: 's', before: 'x' },
    accepted,
  );
  return accepted.mock.calls[0]![0];
}

describe('history as turn rows', () => {
  it.each([
    ['rows', { rows }],
    ['row batches', { rowBatches: [batch('s')] }],
    ['row frames', { rowFrames: true, inflatedBatches: [{ count: 2, updates: rows }] }],
  ])('%s become the page items in order, with each row’s info', async (_name, encoding) => {
    const result = await page(encoding);
    expect(result.updates.map((update: { messageId: string }) => update.messageId)).toEqual(['a1', 'b1', 'b2']);
    expect(result.turnRows).toEqual(infos);
  });

  it('refuses a row batch for another session', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(page({ rowBatches: [batch('other')] })).rejects.toThrow(/batch/);
  });

  it('refuses row frames whose valid rows match the count beside a malformed extra entry', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const inflatedBatches = [{ count: 2, updates: [...rows, { turnId: 'turn:c' }] }];
    await expect(page({ rowFrames: true, inflatedBatches })).rejects.toThrow(/batch/);
  });

  it('serves history_around rows too', async () => {
    const window = await requestHistoryAround(connectionReturning({ hasBefore: true, hasAfter: false, rows }), {
      sessionId: 's',
      itemId: 'b1',
    });
    expect(window.turnRows).toEqual(infos);
    expect(window.updates).toHaveLength(3);
  });

  it('the desktop opts into turn rows', () => {
    const meta = initializeRequest({ name: 'x', version: '1' }, runtime.binary !== undefined)._meta![
      '_mainframe.dev'
    ] as Record<string, unknown>;
    expect(meta.turnRows).toBe(true);
  });
});
