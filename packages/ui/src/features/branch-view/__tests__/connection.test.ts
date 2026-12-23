import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { makeDetail, makeFrame } from '../../shared-sessions/__tests__/fixtures';
import { follow } from '../connection';
import { CODE, relayGrant } from './fake-daemon';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemon: { port: async () => 38001 } }) }));
afterEach(() => vi.unstubAllGlobals());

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
