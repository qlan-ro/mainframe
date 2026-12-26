import { DeleteSharedProject } from '../../cloud-team/DeleteSharedProject';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type * as Known from '../known';
import {
  createMockCloudApi,
  jamesMember,
  memberProject,
  oliviaMember,
  ownerProject,
  workspaceAnswer,
} from '../../cloud-team/__tests__/fixtures';
import { mfToast } from '@/lib/toast';
import { useCloudAccount, type Account } from '../account';
import { CloudAccount } from '../../settings/panes/account/CloudAccount';
import { useKnownCloud } from '../known';
import { People } from '../SharedWork';
import { bindLocalProject, CloudSync, projectAccess, refreshCloud } from '../workspace';

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

const STORED = 'mf:cloud-known';
const local = { id: 'p1', name: 'Northwind' };
const outage = new TypeError('Failed to fetch');

function connect(project = ownerProject) {
  const api = createMockCloudApi({
    workspace: vi.fn().mockResolvedValue({ projects: [project], projectRevisions: {}, issues: [] }),
  });
  const profile = project === ownerProject ? jamesMember : oliviaMember;
  const transport = vi.fn().mockResolvedValue({ status: 200, body: { data: [] } });
  const account: Account = { api, profile, signal: new AbortController().signal, transport };
  bindLocalProject(account, project, local.id);
  act(() => useCloudAccount.setState({ account }));
  return account;
}

async function openMembers(project = ownerProject) {
  const account = connect(project);
  render(
    <>
      <CloudSync />
      <DeleteSharedProject localId={local.id} />
      <People local={local} />
    </>,
  );
  expect(await screen.findByTestId('cloud-team-member-mem-olivia')).toBeVisible();
  return account;
}

/** The store as a new launch of the app builds it, from what is on disk. */
async function relaunch() {
  cleanup();
  vi.resetModules();
  const { useKnownCloud: fresh } = await vi.importActual<typeof Known>('../known');
  act(() => {
    useCloudAccount.setState({ account: null });
    useKnownCloud.setState({ known: fresh.getState().known });
  });
}

afterEach(() => {
  cleanup();
  act(() => {
    useCloudAccount.setState({ account: null });
    useKnownCloud.setState({ known: null });
  });
  localStorage.clear();
  vi.restoreAllMocks();
});

it('keeps members readable through an outage, changes nothing, and recovers', async () => {
  const account = await openMembers();
  vi.mocked(account.api.workspace).mockRejectedValueOnce(outage);
  await act(refreshCloud);
  expect(screen.getByTestId('cloud-saved-notice')).toHaveTextContent('Offline');
  expect(screen.getByTestId('cloud-team-member-mem-olivia')).toBeVisible();
  expect(screen.queryByTestId('cloud-team-manage-mem-olivia')).toBeNull();
  expect(screen.getByTestId('cloud-team-invite-open')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('cloud-team-delete-project')).toHaveAttribute('aria-disabled', 'true');
  expect(projectAccess(local.id)).toBeUndefined();
  await act(refreshCloud);
  expect(screen.queryByTestId('cloud-saved-notice')).toBeNull();
  expect(screen.getByTestId('cloud-team-invite-open')).toBeEnabled();
});

it('starts offline with the last known members, without giving access', async () => {
  await openMembers();
  await relaunch();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  render(<People local={local} />);
  expect(screen.getByTestId('cloud-saved-notice')).toHaveTextContent('Offline');
  expect(screen.getByTestId('cloud-team-member-mem-olivia')).toHaveTextContent('OliviaMember');
  expect(screen.getByTestId('cloud-team-invite-open')).toHaveAttribute('aria-disabled', 'true');
  expect(projectAccess(local.id)).toBeNull();
});

it('does not show the saved copy when Cloud refuses instead of being out of reach', async () => {
  const account = await openMembers();
  vi.mocked(account.api.workspace).mockRejectedValueOnce(new CloudError(403, 'forbidden', 'No.'));
  await act(refreshCloud);
  expect(screen.queryByTestId('cloud-team-member-mem-olivia')).toBeNull();
  expect(screen.getByTestId('retry-cloud-sync')).toBeVisible();
});

it('clears saved shared content on sign-out, even without a live session', async () => {
  await openMembers();
  await relaunch();
  expect(localStorage.getItem(STORED)).toContain('Olivia');
  render(
    <>
      <CloudAccount />
      <People local={local} />
    </>,
  );
  expect(screen.getByTestId('cloud-team-member-mem-olivia')).toBeInTheDocument();
  await userEvent.setup().click(screen.getByTestId('cloud-sign-out'));
  await waitFor(() => expect(localStorage.getItem(STORED)).toBeNull());
  expect(screen.queryByTestId('cloud-team-member-mem-olivia')).toBeNull();
  expect(screen.getByTestId('project-sign-in')).toBeInTheDocument();
  // It is still shared, so it must not read as private.
  expect(screen.queryByText(/Only you can see this project/)).toBeNull();
  cleanup();
  render(<People local={{ id: 'never-shared', name: 'Notes' }} />);
  expect(screen.getByText(/^Only you can see this project\./)).toBeVisible();
});

it('tells a removed member once, hides the members and says their forks stay', async () => {
  const told = vi.spyOn(mfToast, 'info').mockImplementation(() => undefined);
  const account = await openMembers(memberProject);
  vi.mocked(account.api.workspace).mockResolvedValue(workspaceAnswer());
  await act(refreshCloud);
  await act(refreshCloud);
  expect(screen.getByTestId('cloud-access-ended')).toHaveTextContent(
    /^You no longer have access.*Your forks move to No project/,
  );
  expect(screen.queryByTestId('cloud-team-member-mem-james')).toBeNull();
  expect(screen.queryByTestId('cloud-team-invite-open')).toBeNull();
  expect(told).toHaveBeenCalledOnce();
  expect(told.mock.calls[0]?.[0]).toBe('You no longer have access to Northwind');
  expect(localStorage.getItem(STORED)).not.toContain('James');
});

it.each([
  ['leave', memberProject, 'cloud-team-leave', /^You left the shared project.*ask the owner for a new invitation/],
  [
    'delete',
    ownerProject,
    'cloud-team-delete-project',
    /^You deleted the shared project.*can’t be shared again.*create a new project/,
  ],
])('after a person chooses to %s it, says so and what they can do next', async (_, project, button, message) => {
  const told = vi.spyOn(mfToast, 'info').mockImplementation(() => undefined);
  const user = userEvent.setup();
  const account = await openMembers(project);
  vi.mocked(account.api.workspace).mockResolvedValue(workspaceAnswer());
  if (button === 'cloud-team-leave') await user.click(screen.getByTestId('cloud-team-self'));
  await user.click(await screen.findByTestId(button));
  await user.click(screen.getByTestId('cloud-team-action-confirm'));
  expect(await screen.findByTestId('cloud-access-ended')).toHaveTextContent(message);
  await waitFor(() => expect(account.api.workspace).toHaveBeenCalledTimes(2));
  expect(told).not.toHaveBeenCalled();
});
