/** A phone paired with a worker learns there which shared project a local one is a copy of. */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget, Project } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { setCloudLink } from '@/lib/api/projects';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { createMockCloudApi, jamesMember, ownerProject, workspaceAnswer } from '../../cloud-team/__tests__/fixtures';
import { useCloudAccount, type Account } from '../../cloud/account';
import { bindLocalProject, CloudSync, refreshCloud } from '../../cloud/workspace';
import { confirmWorkerBinding } from '../../sessions/run-on/worker-bindings';
import { WorkerLinks } from '../WorkerLinks';

vi.mock('@/lib/api/projects', () => ({ setCloudLink: vi.fn(), getProjects: vi.fn() }));
const tell = vi.mocked(setCloudLink);
const target = (id: string): DaemonTarget => ({ id, kind: 'remote', label: id, baseUrl: 'http://w', token: 't' });

function start(workerId: string) {
  setActiveDaemon(target(workerId));
  const api = createMockCloudApi({
    workspace: vi.fn().mockResolvedValue(workspaceAnswer({ projects: [ownerProject] })),
  });
  const account: Account = { api, profile: jamesMember, signal: new AbortController().signal, transport: vi.fn() };
  useCloudAccount.setState({ account });
  bindLocalProject(account, ownerProject, 'p1', 'mac');
  useProjectsStore.setState({ projects: [{ id: 'p1' }, { id: 'copy' }, { id: 'mine' }] as Project[] });
  render(
    <>
      <CloudSync />
      <WorkerLinks port={1} />
    </>,
  );
}

beforeEach(() => {
  tell.mockReset().mockResolvedValue({ cloudProjectId: ownerProject.id });
});
afterEach(() => {
  cleanup();
  act(() => {
    useCloudAccount.setState({ account: null });
    useProjectsStore.setState({ projects: [] });
  });
  localStorage.clear();
  setActiveDaemon(target('local'));
});

it('names the linked project once, and tries a failed try again with the next refresh', async () => {
  tell.mockRejectedValueOnce(new Error('offline'));
  start('mac');
  await waitFor(() => expect(tell).toHaveBeenCalledTimes(1));
  await act(refreshCloud);
  expect(tell.mock.calls).toEqual(Array(2).fill([1, 'p1', ownerProject.id]));
  await act(refreshCloud);
  expect(tell).toHaveBeenCalledTimes(2);
});

it('names the copy a server was given through Run on, and stops asking a worker too old for it', async () => {
  confirmWorkerBinding({ originWorkerId: 'mac', originProjectId: 'p1', workerId: 'server' }, 'copy');
  tell.mockRejectedValue(new ApiRequestError('Not found', [], 404));
  start('server');
  await waitFor(() => expect(tell).toHaveBeenCalledWith(1, 'copy', ownerProject.id));
  await act(refreshCloud);
  expect(tell).toHaveBeenCalledTimes(1);
});

it('leaves a project worker alone, which belongs to one shared project anyway', async () => {
  confirmWorkerBinding({ originWorkerId: 'mac', originProjectId: 'p1', workerId: 'workspace:w' }, 'copy');
  start('workspace:w');
  await act(refreshCloud);
  expect(tell).not.toHaveBeenCalled();
});
