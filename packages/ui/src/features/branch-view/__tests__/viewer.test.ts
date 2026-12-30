import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../../cloud/account';
import { makeDetail, makeFrame, OLIVIA } from '../../shared-sessions/__tests__/fixtures';
import { isFrame, type SharedFrame, type SharedStreamEvent } from '../../shared-sessions/types';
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
  const port = viewer(
    { account, api, member: OLIVIA.membershipId, localId: 'local', transport, trust: async () => undefined },
    save,
  );
  return { get, port };
}

async function connected() {
  await vi.waitFor(() => expect(connection).toBeDefined());
  return connection!;
}

function follow(port: ReturnType<typeof viewer>) {
  const seen: string[] = [];
  const close = port.subscribe(share, (event: SharedStreamEvent) =>
    seen.push(typeof event === 'string' ? event : isFrame(event) ? event.revision : event.reason),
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
  ['the session became another conversation', new CloudError(410, 'share_history_changed', ''), 'changed'],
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

const refusal = { code: '12345', peer: { userId: 'u', membershipId: 'm', publicKey: 'k' } };

it('hides the session when the sharer’s device changes, and waits for the viewer to check it', async () => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen } = follow(port);
  (await connected()).frame(makeFrame());
  connection!.closed({ ...refusal, reason: 'unverified' });
  await vi.advanceTimersByTimeAsync(120000);
  expect(seen).toEqual(['rev-1', 'unverified']);
  expect(get).toHaveBeenCalledTimes(1);
  await expect(port.fork(share, 'rev-1')).rejects.toThrow();
});

it('keeps asking less and less often until the owner trusts this device', async () => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen, close } = follow(port);
  const wait = { ...refusal, reason: 'waiting-for-owner' } as const;
  (await connected()).closed(wait);
  await vi.advanceTimersByTimeAsync(4999);
  expect(get).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  connection!.closed(wait);
  await vi.advanceTimersByTimeAsync(9999);
  expect(get).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  connection!.frame(makeFrame());
  expect(seen).toEqual(['waiting-for-owner', 'waiting-for-owner', 'rev-1']);
  close();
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

it('reconnects at once when a live connection drops, without calling the worker offline', async () => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen, close } = follow(port);
  (await connected()).frame(makeFrame());
  await vi.advanceTimersByTimeAsync(5000);
  const dropped = connection!;
  dropped.closed('lost');
  await vi.advanceTimersByTimeAsync(0);
  expect(connection).not.toBe(dropped);
  connection!.frame(makeFrame({ revision: 'rev-2' }));
  expect(seen).toEqual(['rev-1', 'connecting', 'rev-2']);
  expect(get).toHaveBeenCalledTimes(2);
  close();
});

it('calls the worker offline once a reconnect closes without a frame, and first asks again soon', async () => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen, close } = follow(port);
  (await connected()).frame(makeFrame());
  await vi.advanceTimersByTimeAsync(5000);
  connection!.closed('lost');
  await vi.advanceTimersByTimeAsync(0);
  connection!.closed('lost');
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual(['rev-1', 'connecting', 'offline']);
  const asked = get.mock.calls.length;
  await vi.advanceTimersByTimeAsync(500);
  expect(get).toHaveBeenCalledTimes(asked + 1);
  connection!.closed('lost');
  await vi.advanceTimersByTimeAsync(1999);
  expect(get).toHaveBeenCalledTimes(asked + 2);
  await vi.advanceTimersByTimeAsync(1);
  expect(get).toHaveBeenCalledTimes(asked + 3);
  close();
});

it('does not spin when every connection drops right after its first frame', async () => {
  vi.useFakeTimers();
  const { get, port } = setup();
  const { seen, close } = follow(port);
  let last: ShareReceiver | undefined;
  await connected();
  for (let i = 0; i < 200; i++) {
    if (connection !== last) {
      last = connection!;
      last.frame(makeFrame());
      last.closed('lost');
    }
    await vi.advanceTimersByTimeAsync(10);
  }
  expect(get.mock.calls.length).toBeLessThan(6);
  expect(seen).not.toContain('offline');
  close();
});

function heldCheck(get: ReturnType<typeof setup>['get']) {
  let allow!: (detail: typeof share) => void;
  get.mockReturnValueOnce(new Promise((resolve) => (allow = resolve)));
  return (detail: typeof share) => allow(detail);
}

it('forks the reviewed messages when an ordinary update arrives during the access check', async () => {
  const copies: string[] = [];
  const { get, port } = setup(async (frame) => {
    copies.push(frame.revision);
  });
  const { close } = follow(port);
  (await connected()).frame(makeFrame());
  const allow = heldCheck(get);
  const saving = port.fork(share, 'rev-1');
  connection!.frame(makeFrame({ revision: 'rev-2' }));
  allow(share);
  await saving;
  expect(copies).toEqual(['rev-1']);
  close();
});

it.each([
  ['the owner changed who can read it', { ...share, revision: share.revision + 1 }],
  ['another membership holds the grant', { ...share, viewerMembershipId: 'mem-other' }],
])('refuses a fork when %s during the access check', async (_, detail) => {
  const save = vi.fn(async () => undefined);
  const { get, port } = setup(save);
  const { close } = follow(port);
  (await connected()).frame(makeFrame());
  const allow = heldCheck(get);
  const saving = port.fork(share, 'rev-1');
  allow(detail);
  await expect(saving).rejects.toThrow('Access to this session changed.');
  expect(save).not.toHaveBeenCalled();
  close();
});

it('refuses a fork when the sharer’s device stops being trusted during the access check', async () => {
  const save = vi.fn(async () => undefined);
  const { get, port } = setup(save);
  const { close } = follow(port);
  (await connected()).frame(makeFrame());
  const allow = heldCheck(get);
  const saving = port.fork(share, 'rev-1');
  connection!.closed({ ...refusal, reason: 'unverified' });
  allow(share);
  await expect(saving).rejects.toThrow('Access to this session changed.');
  expect(save).not.toHaveBeenCalled();
  close();
});
