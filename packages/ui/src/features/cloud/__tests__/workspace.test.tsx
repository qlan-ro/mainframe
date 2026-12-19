import { useProjectKnowledge } from '../project-knowledge';
import { act, render, renderHook, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CloudWorkspace } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createMockCloudApi, jamesMember, ownerProject } from '../../cloud-team/__tests__/fixtures';
import { useCloudAccount, type Account } from '../account';
import { CloudSync, bindLocalProject, openSharedHome, refreshCloud, useSharedWork } from '../workspace';
import { createNamedProject } from '@/lib/api/projects';

vi.mock('@/lib/api/projects', () => ({ createNamedProject: vi.fn() }));
vi.mock('@/store/projects', () => ({
  reloadProjects: vi.fn(),
  useProjectsStore: { getState: () => ({ listed: true, projects: [{ id: 'p1' }, { id: 'p2' }] }) },
}));
const other = { ...ownerProject, id: 'other', membershipId: 'other-id' };
const initial = { projects: [ownerProject, other], issues: [], invitations: [] };
function setup() {
  const api = createMockCloudApi({ workspace: vi.fn().mockResolvedValue(initial) });
  const account: Account = { api, profile: jamesMember, signal: new AbortController().signal, transport: vi.fn() };
  useCloudAccount.setState({ account });
  bindLocalProject(account, ownerProject, 'p1');
  bindLocalProject(account, other, 'p2');
  render(<CloudSync />);
  return account;
}
afterEach(() => {
  cleanup();
  useCloudAccount.setState({ account: null });
  localStorage.clear();
  vi.clearAllMocks();
});

it('a late refresh cannot bring back a project after access ends', async () => {
  const account = setup();
  const { result } = renderHook(() => useSharedWork('p1'));
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  let finish!: (snapshot: CloudWorkspace) => void;
  vi.mocked(account.api.workspace)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce({ ...initial, projects: [] });
  const late = refreshCloud();
  await act(refreshCloud);
  await act(async () => {
    finish(initial);
    await late;
  });
  expect(result.current?.project).toBeUndefined();
  await expect(openSharedHome(account, { ...ownerProject, membershipId: 'former' }, 41001)).rejects.toThrow(
    'access changed',
  );
  expect(createNamedProject).not.toHaveBeenCalled();
});

it('opening an assignment targets only its membership and does not attach a similarly named project', async () => {
  const account = setup();
  const { result, rerender } = renderHook((id) => useSharedWork(id), { initialProps: 'p1' });
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  await act(async () => {
    expect(await openSharedHome(account, ownerProject, 41001, 'issue-one')).toBe('p1');
  });
  expect(result.current?.openIssue).toBe('issue-one');
  rerender('p2');
  expect(result.current?.project).toEqual(other);
  expect(result.current?.openIssue).toBeUndefined();
  act(() => useCloudAccount.setState({ account: null }));
  expect(result.current).toBeNull();
});

it('receives new instructions on sync and forgets them when membership ends', async () => {
  const account = setup();
  const rule = { instructions: 'Use titles', revision: 1, entries: [] };
  vi.mocked(account.transport).mockResolvedValue({ status: 200, body: { data: rule } });
  const { result } = renderHook(() => useProjectKnowledge(useSharedWork('p1')));
  await waitFor(() => expect(result.current?.value).toEqual(rule));
  const latest = { ...rule, instructions: 'Use issue numbers', revision: 2 };
  vi.mocked(account.transport).mockResolvedValue({ status: 200, body: { data: latest } });
  vi.mocked(account.api.workspace)
    .mockResolvedValueOnce({ ...initial, projects: [{ ...ownerProject }] })
    .mockResolvedValueOnce({ ...initial, projects: [] });
  await act(refreshCloud);
  await waitFor(() => expect(result.current?.value).toEqual(latest));
  await act(refreshCloud);
  expect(result.current).toBeNull();
});
