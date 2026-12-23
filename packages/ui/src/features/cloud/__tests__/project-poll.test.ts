// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudApi, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { followProject, setOnScreen, setProjectRevisions } from '../project-poll';
import { withSharedMembers } from '../shared-members';

const signal = new AbortController().signal;
const stops: (() => void)[] = [];
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function follow(read = vi.fn(async () => true)) {
  stops.push(followProject({ projectId: 'p', signal, everyMs: 10_000, read }).stop);
  return read;
}

beforeEach(() => {
  vi.useFakeTimers();
  setProjectRevisions();
  setOnScreen(['p']);
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
});

it('leaves an unchanged project alone and reads a changed one on screen at once', async () => {
  setProjectRevisions({ p: '1.0' });
  const read = follow();
  await pass(20 * 60_000);
  expect(read).toHaveBeenCalledTimes(1);
  setProjectRevisions({ p: '2.0', other: '9.0' });
  await pass(0);
  expect(read).toHaveBeenCalledTimes(2);
  setProjectRevisions({ p: '2.0', other: '10.0' });
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(2);
});

it('lets a changed project wait up to a minute while nobody looks at it', async () => {
  setOnScreen([]);
  setProjectRevisions({ p: '1.0' });
  const read = follow();
  await pass(5000);
  setProjectRevisions({ p: '2.0' });
  await pass(50_000);
  expect(read).toHaveBeenCalledTimes(1);
  await pass(10_000);
  expect(read).toHaveBeenCalledTimes(2);
  setProjectRevisions({ p: '3.0' });
  setOnScreen(['p']);
  await pass(0);
  expect(read).toHaveBeenCalledTimes(3);
});

it('keeps the old pace with a Cloud that sends no revisions, one request at a time', async () => {
  let finish!: (worked: boolean) => void;
  const read = follow(vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve))));
  await pass(35_000);
  expect(read).toHaveBeenCalledTimes(1);
  finish(true);
  await pass(10_000);
  expect(read).toHaveBeenCalledTimes(2);
});

it('tries again after a failure although nothing changed', async () => {
  setProjectRevisions({ p: '1.0' });
  const read = follow(vi.fn(async () => true).mockRejectedValueOnce(new Error('offline')));
  await pass(10_000);
  expect(read).toHaveBeenCalledTimes(2);
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads the members once for every loop until the project changes or this person removes one', async () => {
  const members = vi.fn(async (): Promise<CloudMember[]> => []);
  const plain = { members, remove: vi.fn(async () => null), transfer: vi.fn() } as unknown as CloudApi;
  const api = withSharedMembers(plain);
  setProjectRevisions({ p: '1.0' });
  await Promise.all([api.members('p'), api.members('p'), api.members('p')]);
  await pass(60_000);
  await api.members('p');
  expect(members).toHaveBeenCalledTimes(1);
  setProjectRevisions({ p: '2.0' });
  await api.members('p');
  expect(members).toHaveBeenCalledTimes(2);
  await api.remove('p', 'olivia');
  await api.members('p');
  expect(members).toHaveBeenCalledTimes(3);
  members.mockRejectedValueOnce(new Error('offline'));
  setProjectRevisions({ p: '3.0' });
  await expect(api.members('p')).rejects.toThrow('offline');
  await expect(api.members('p')).resolves.toEqual([]);
});
