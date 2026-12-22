import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { KeyChanged } from '../../cloud/relay-device';
import { makeDetail, makeFrame } from '../../shared-sessions/__tests__/fixtures';
import { follow } from '../connection';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemon: { port: async () => 38001 } }) }));
afterEach(() => vi.unstubAllGlobals());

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
