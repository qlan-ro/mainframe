import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../../cloud/account';
import { makeDetail, makeFrame, OLIVIA } from '../../shared-sessions/__tests__/fixtures';
import type { SharedFrame, SharedStreamEvent } from '../../shared-sessions';
import type { ShareReceiver } from '../transport';
import { viewer } from '../viewer';

const boundary = vi.hoisted(() => ({
  account: { signal: new AbortController().signal } as Account,
  member: 'mem-olivia' as string | null,
}));
vi.mock('../../cloud/workspace', () => ({
  projectAccess: () => boundary.member && { account: boundary.account, project: { membershipId: boundary.member } },
}));

const share = makeDetail();
let connection: ShareReceiver | undefined;

function setup(save: (frame: SharedFrame, requestId: string) => Promise<void> = async () => undefined) {
  const api = createCloudSharesApi(async () => {
    throw new Error('unexpected network');
  }, share.projectId);
  const get = vi.spyOn(api, 'get').mockResolvedValue(share);
  const transport = {
    open(_: unknown, receiver: ShareReceiver) {
      connection = receiver;
      return () => {
        connection = undefined;
      };
    },
  };
  const { account } = boundary;
  const port = viewer({ account, api, member: OLIVIA.membershipId, localId: 'local', transport }, save);
  return { get, port };
}

async function connected() {
  await vi.waitFor(() => expect(connection).toBeDefined());
  return connection!;
}

function follow(port: ReturnType<typeof viewer>) {
  const seen: string[] = [];
  const close = port.subscribe(share, (event: SharedStreamEvent) =>
    seen.push(typeof event === 'string' ? event : event.revision),
  );
  return { seen, close };
}

beforeEach(() => {
  connection = undefined;
  boundary.member = OLIVIA.membershipId;
});
afterEach(() => vi.useRealTimers());

it.each([
  ['the owner stopped sharing', new CloudError(404, 'share_not_found', ''), 'ended'],
  ['the viewer left the project', new CloudError(404, 'project_not_found', ''), 'removed'],
])('says so when the connection drops because %s, and stops trying', async (_, refusal, status) => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen } = follow(port);
  (await connected()).frame(makeFrame());
  get.mockRejectedValue(refusal);
  connection!.closed('lost');
  await vi.advanceTimersByTimeAsync(10000);
  expect(seen).toEqual(['rev-1', 'connecting', status]);
  await expect(port.fork(share, 'rev-1')).rejects.toThrow();
});

it('tells an offline worker from an unreachable Cloud, and goes live again after both', async () => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen, close } = follow(port);
  (await connected()).closed('lost');
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual(['offline']);
  get.mockRejectedValue(new TypeError('Failed to fetch'));
  await vi.advanceTimersByTimeAsync(2000);
  expect(seen).toEqual(['offline', 'disconnected']);
  get.mockResolvedValue(share);
  await vi.advanceTimersByTimeAsync(2000);
  connection!.frame(makeFrame({ revision: 'rev-2' }));
  expect(seen).toEqual(['offline', 'disconnected', 'rev-2']);
  close();
});

it('hides the session when the person’s project access changes under the same share', async () => {
  boundary.member = null;
  const { port } = setup();
  const { seen } = follow(port);
  await vi.waitFor(() => expect(seen).toEqual(['removed']));
  expect(connection).toBeUndefined();
});

it('never reconnects to a worker whose key changed', async () => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen } = follow(port);
  (await connected()).closed('key-changed');
  await vi.advanceTimersByTimeAsync(10000);
  expect(seen).toEqual(['key-changed']);
  expect(get).toHaveBeenCalledTimes(1);
});

it('never saves a private fork when the view closes and reopens during the access check', async () => {
  const copies: string[] = [];
  const { get, port } = setup(async (frame) => {
    copies.push(frame.revision);
  });
  const first = follow(port);
  (await connected()).frame(makeFrame());
  let allow!: (detail: typeof share) => void;
  get.mockReturnValueOnce(new Promise((resolve) => (allow = resolve)));
  const saving = port.fork(share, 'rev-1');
  first.close();
  const next = follow(port);
  (await connected()).frame(makeFrame({ revision: 'rev-2' }));
  allow(share);
  await expect(saving).rejects.toThrow();
  expect(copies).toEqual([]);
  await port.fork(share, 'rev-2');
  expect(copies).toEqual(['rev-2']);
  next.close();
});

it('retries the same private fork after a lost response and reopening the view', async () => {
  const requests = new Set<string>();
  for (const attempt of [1, 2]) {
    const { port } = setup(async (_, requestId) => {
      requests.add(requestId);
      if (attempt === 1) throw new Error('lost response');
    });
    const { close } = follow(port);
    (await connected()).frame(makeFrame());
    const result = port.fork(share, 'rev-1');
    if (attempt === 1) await expect(result).rejects.toThrow('lost response');
    else await result;
    close();
  }
  expect(requests.size).toBe(1);
});
