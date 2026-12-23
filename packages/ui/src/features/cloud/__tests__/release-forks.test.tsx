import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import { mfToast } from '@/lib/toast';
import { createMockCloudApi, jamesMember, ownerProject, workspaceAnswer } from '../../cloud-team/__tests__/fixtures';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { useCloudAccount, type Account } from '../account';
import { ReleaseForks } from '../release-forks';
import { bindLocalProject, CloudSync, refreshCloud } from '../workspace';

const fake = vi.hoisted(() => ({ release: vi.fn() }));
vi.mock('../../projects/placement/worker-client', () => ({
  workerApi: async (workerId: string) => ({ releaseForks: (localId: string) => fake.release(workerId, localId) }),
}));

let serial = 0;
let lost = ownerProject;
let account: Account;
const link = (workerId: string, localId: string, membershipId = lost.membershipId) =>
  localStorage.setItem('mf:project-link:' + JSON.stringify([workerId, jamesMember.id, lost.id, membershipId]), localId);
const worker = (online: boolean) => ({ items: [], projects: [], bots: {}, unread: [], online });
const answer = (projects = [lost]) => vi.mocked(account.api.workspace).mockResolvedValue(workspaceAnswer({ projects }));

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(mfToast, 'info').mockImplementation(() => undefined);
  fake.release.mockReset().mockResolvedValue({ releasedChatIds: ['fork'] });
  lost = { ...ownerProject, membershipId: `seat-${serial++}` };
  const signal = new AbortController().signal;
  account = { api: createMockCloudApi(), profile: jamesMember, signal, transport: vi.fn() };
  answer();
  useCloudAccount.setState({ account });
  bindLocalProject(account, lost, 'here');
  render(
    <>
      <CloudSync />
      <ReleaseForks />
    </>,
  );
  await act(refreshCloud);
});
afterEach(() => {
  cleanup();
  act(() => {
    useCloudAccount.setState({ account: null });
    useWorkerSessions.setState({ workers: {} });
  });
  localStorage.clear();
  vi.restoreAllMocks();
});

it('gives the forks back once, on every worker that has the project, when Cloud confirms the loss', async () => {
  link('studio', 'there');
  link('workspace:team', 'team-copy');
  act(() => useWorkerSessions.setState({ workers: { studio: worker(true) } as never }));
  await act(refreshCloud);
  expect(fake.release).not.toHaveBeenCalled();
  vi.mocked(account.api.workspace).mockRejectedValueOnce(new TypeError('offline'));
  await act(refreshCloud);
  expect(fake.release).not.toHaveBeenCalled();
  answer([]);
  await act(refreshCloud);
  expect(fake.release.mock.calls.map(([, id]) => id as string).sort()).toEqual(['here', 'there']);
  await act(refreshCloud);
  expect(fake.release).toHaveBeenCalledTimes(2);
});

it('waits for a worker that is offline, and asks again after a failure', async () => {
  link('studio', 'there');
  act(() => useWorkerSessions.setState({ workers: { studio: worker(false) } as never }));
  fake.release.mockRejectedValueOnce(new TypeError('down'));
  answer([]);
  await act(refreshCloud);
  expect(fake.release.mock.calls.map(([, id]) => id as string)).toEqual(['here']);
  act(() => useWorkerSessions.setState({ workers: { studio: worker(true) } as never }));
  await act(refreshCloud);
  await waitFor(() => expect(fake.release).toHaveBeenCalledTimes(3));
  expect(
    fake.release.mock.calls
      .slice(1)
      .map(([, id]) => id as string)
      .sort(),
  ).toEqual(['here', 'there']);
});

it('leaves a project alone that is linked again under a new membership, and one its worker refuses', async () => {
  const back = { ...lost, membershipId: `${lost.membershipId}-again` };
  link('studio', 'there');
  link('studio', 'there', back.membershipId);
  act(() => useWorkerSessions.setState({ workers: { studio: worker(true) } as never }));
  fake.release.mockRejectedValue(new ApiRequestError('Not allowed.', [], 403));
  answer([back]);
  await act(refreshCloud);
  await act(refreshCloud);
  expect(fake.release.mock.calls.map(([, id]) => id as string)).toEqual(['here']);
});
