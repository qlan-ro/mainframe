import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { KeyChanged } from '../../cloud/relay-device';
import { makeDetail, makeFrame } from '../../shared-sessions/__tests__/fixtures';
import { follow } from '../connection';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemon: { port: async () => 38001 } }) }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const share = makeDetail();
const binding = {
  kind: 'share',
  projectId: share.projectId,
  resourceId: share.id,
  sourceId: share.sourceId,
  revision: String(share.revision),
  viewer: { membershipId: share.viewerMembershipId, publicKey: 'local' },
  owner: { membershipId: share.ownerId },
};
const grant = { binding, ticket: 'single-use', connectionId: 'pair' };
const transport: CloudTransport = async () => ({ status: 200, body: { data: grant } });
const account = {
  profile: { id: 'viewer', name: 'Viewer' },
  api: createCloudApi(transport),
  transport,
  signal: new AbortController().signal,
};

it.each([200, 409])('keeps decryption on the local worker and handles HTTP %i', async (status) => {
  const urls: string[] = [];
  const frame = makeFrame();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    urls.push(url);
    if (url.endsWith('/device')) return Response.json({ data: { publicKey: 'local' } });
    expect(JSON.parse(String(init.body))).toEqual(grant);
    return new Response(JSON.stringify(frame) + '\n\n', { status });
  });
  const receive = vi.fn();
  const failed = vi.fn();
  const close = follow(account, share, receive, failed);
  await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
  close();
  expect(urls).toEqual(['http://127.0.0.1:38001/api/relay/device', 'http://127.0.0.1:38001/api/relay/view']);
  if (status === 409) {
    expect(failed).toHaveBeenCalledWith(expect.any(KeyChanged));
    expect(receive).not.toHaveBeenCalled();
  } else expect(receive).toHaveBeenCalledWith(frame);
});

it('keeps a slow first frame alive while progress arrives and gives up when it stops', async () => {
  vi.useFakeTimers();
  const frame = makeFrame();
  let body!: ReadableStreamDefaultController<Uint8Array>;
  let aborted = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/device')) return Response.json({ data: { publicKey: 'local' } });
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
