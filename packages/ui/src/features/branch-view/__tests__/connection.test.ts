import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { makeDetail, makeFrame } from '../../shared-sessions/__tests__/fixtures';
import { follow } from '../connection';
import { CODE, relayGrant } from './fake-daemon';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemon: { port: async () => 38001 } }) }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const share = makeDetail();
const grant = relayGrant(share);
const transport: CloudTransport = async () => ({ status: 200, body: { data: grant } });
const account = {
  profile: { id: 'viewer', name: 'Viewer' },
  api: createCloudApi(transport),
  transport,
  signal: new AbortController().signal,
};

const refusal = { reason: 'unverified', code: CODE, peer: grant.binding.owner };

it.each([
  ['a stream', () => new Response(JSON.stringify(makeFrame()) + '\n\n'), null],
  ['a device it doesn’t trust', () => Response.json({ error: 'No.', ...refusal }, { status: 409 }), refusal],
])('keeps decryption on the local worker and reports %s', async (_, answer, expected) => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    urls.push(url);
    if (url.endsWith('/device')) return Response.json({ data: { publicKey: grant.binding.viewer.publicKey } });
    expect(JSON.parse(String(init.body))).toEqual(grant);
    return answer();
  });
  const receive = vi.fn();
  const failed = vi.fn();
  const close = follow(account, share, receive, failed);
  await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
  close();
  expect(urls).toEqual(['http://127.0.0.1:38001/api/relay/device', 'http://127.0.0.1:38001/api/relay/view']);
  expect(failed).toHaveBeenCalledWith(expected);
  expect(receive.mock.calls).toEqual(expected ? [] : [[makeFrame()]]);
});

it('keeps a slow first frame alive while progress arrives and gives up when it stops', async () => {
  vi.useFakeTimers();
  const frame = makeFrame();
  let body!: ReadableStreamDefaultController<Uint8Array>;
  let aborted = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/device')) return Response.json({ data: { publicKey: grant.binding.viewer.publicKey } });
    init.signal?.addEventListener('abort', () => {
      aborted = true;
      body.error(new Error('aborted'));
    });
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    return new Response(new ReadableStream({ start: (controller) => void (body = controller) }));
  });
  const receive = vi.fn();
  const failed = vi.fn();
  follow(account, share, receive, failed);
  await vi.advanceTimersByTimeAsync(25_000);
  for (let part = 0; part < 6; part++) {
    body.enqueue(new TextEncoder().encode('\n'));
    await vi.advanceTimersByTimeAsync(5000);
  }
  expect(aborted).toBe(false);
  body.enqueue(new TextEncoder().encode(JSON.stringify(frame) + '\n'));
  await vi.advanceTimersByTimeAsync(0);
  expect(receive).toHaveBeenCalledExactlyOnceWith(frame);
  await vi.advanceTimersByTimeAsync(7000);
  expect(failed).toHaveBeenCalledOnce();
});
