import { expect, it, vi } from 'vitest';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../../cloud/account';
import { makeDetail, makeFrame, OLIVIA } from '../../shared-sessions/__tests__/fixtures';
import { viewer } from '../viewer';
import type { Frame } from '../frames';

const boundary = vi.hoisted(() => ({
  account: {} as Account,
  open: undefined as undefined | ((frame: Frame) => void),
}));
vi.mock('../../cloud/workspace', () => ({
  projectAccess: () => ({ account: boundary.account, project: { membershipId: 'mem-olivia' } }),
}));
vi.mock('../connection', () => ({
  follow: (_api: unknown, _viewer: string, receive: (frame: Frame) => void) => {
    boundary.open = receive;
    return () => {
      boundary.open = undefined;
    };
  },
}));

it('never saves a private fork when the worker disconnects during the access check and the view reopens', async () => {
  const share = makeDetail();
  const api = createCloudSharesApi(async () => {
    throw new Error('unexpected network');
  }, share.projectId);
  vi.spyOn(api, 'get').mockResolvedValue(share);
  const copies: Frame[] = [];
  const port = viewer(
    { account: boundary.account, api, member: OLIVIA.membershipId, port: 0, localId: 'local' },
    async (frame) => {
      copies.push(frame);
    },
  );
  const close = port.subscribe(share, () => {});
  await vi.waitFor(() => expect(boundary.open).toBeDefined());
  boundary.open!(makeFrame());
  let allow!: (detail: typeof share) => void;
  const check = new Promise<typeof share>((resolve) => {
    allow = resolve;
  });
  vi.mocked(api.get).mockReturnValueOnce(check);
  const saving = port.fork(share, 'rev-1');
  close();
  const closeNext = port.subscribe(share, () => {});
  await vi.waitFor(() => expect(boundary.open).toBeDefined());
  boundary.open!(makeFrame({ revision: 'rev-2' }));
  allow(share);
  await expect(saving).rejects.toThrow();
  expect(copies).toEqual([]);
  await port.fork(share, 'rev-2');
  expect(copies.map((c) => c.revision)).toEqual(['rev-2']);
  closeNext();
});

it('retries the same private fork after a lost response and reopening the view', async () => {
  const share = makeDetail();
  const api = createCloudSharesApi(async () => {
    throw new Error('unexpected network');
  }, share.projectId);
  vi.spyOn(api, 'get').mockResolvedValue(share);
  const scope = { account: boundary.account, api, member: OLIVIA.membershipId, port: 0, localId: 'local' };
  const chats = new Set<string>();
  for (const attempt of [1, 2]) {
    const port = viewer(scope, async (_, requestId) => {
      chats.add(requestId);
      if (attempt === 1) throw new Error('lost response');
    });
    const close = port.subscribe(share, () => {});
    await vi.waitFor(() => expect(boundary.open).toBeDefined());
    boundary.open!(makeFrame());
    const result = port.fork(share, 'rev-1');
    if (attempt === 1) await expect(result).rejects.toThrow('lost response');
    else await result;
    close();
  }
  expect(chats.size).toBe(1);
});
