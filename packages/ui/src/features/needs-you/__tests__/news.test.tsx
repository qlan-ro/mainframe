import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { CloudNotice } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';
import { mfToast } from '@/lib/toast';
import { useFollowedShare } from '../../branch-view/navigation';
import { useCloudAccount } from '../../cloud/account';
import { bindLocalProject } from '../../cloud/workspace';
import { ownerProject, workspaceAnswer } from '../../cloud-team/__tests__/fixtures';
import { mine, published, renderHome, share, update } from '../../my-work/__tests__/home-overview-harness';

const from = { membershipId: 'mem-olivia', name: 'Olivia' };
const notice = (over: Partial<CloudNotice> = {}): CloudNotice => ({
  id: 4,
  kind: 'session',
  projectId: ownerProject.id,
  itemId: 'share-1',
  from,
  createdAt: new Date().toISOString(),
  ...over,
});
const needs = () => within(screen.getByTestId('needs-you'));
const account = () => useCloudAccount.getState().account!;
const asked = () => vi.spyOn(account().api, 'workspace');

afterEach(() => {
  useFollowedShare.setState({ followed: null });
  vi.restoreAllMocks();
});

it('keeps news across refreshes and a reopened window until it is dismissed, and asks Cloud only for what is new', async () => {
  const user = userEvent.setup();
  const { unmount } = renderHome();
  await share({ notices: [notice()], noticesCursor: 4, issues: [mine()] });
  expect(await needs().findByText('Olivia shared it with you')).toBeVisible();
  const cloud = asked();
  cloud.mockResolvedValue(workspaceAnswer({ projects: [ownerProject], issues: [mine()], noticesCursor: 4 }));
  unmount();
  renderHome();
  await waitFor(() => expect(cloud).toHaveBeenCalled());
  expect(cloud).toHaveBeenLastCalledWith({ revision: undefined, since: 4 });
  expect(await needs().findByText('Olivia shared it with you')).toBeVisible();
  await user.click(needs().getByRole('button', { name: 'Dismiss Shared session' }));
  expect(needs().queryByText('Olivia shared it with you')).toBeNull();
  expect(needs().getByText('Finalize launch brief')).toBeVisible();
});

it('counts only what waits for an answer', async () => {
  renderHome();
  await share(
    { notices: [notice({ kind: 'artifact', itemId: 'guide' })], noticesCursor: 1, issues: [mine()] },
    {
      [ownerProject.id]: [published(ownerProject, 'guide', 'Brand guide', 20)],
    },
  );
  expect(await needs().findByText('Olivia published it')).toBeVisible();
  expect(needs().getByText('Brand guide')).toBeVisible();
  expect(needs().getByText('1')).toBeVisible();
});

it('says that access to a project ended, and leaves the row until it is dismissed', async () => {
  vi.spyOn(mfToast, 'info').mockImplementation(() => undefined);
  const user = userEvent.setup();
  renderHome();
  await share({});
  await update({ projects: [] });
  expect(await needs().findByText('You no longer have access')).toBeVisible();
  const dismiss = needs().getByRole('button', { name: 'Dismiss Northwind' });
  // Nothing else in the row takes the focus, so a hidden button would be out of the keyboard's reach.
  expect(dismiss.closest('.hidden')).toBeNull();
  dismiss.focus();
  await user.keyboard('{Enter}');
  expect(screen.queryByText('You no longer have access')).toBeNull();
});

it('opens the shared session and treats it as read', async () => {
  const user = userEvent.setup();
  renderHome();
  await share({ notices: [notice()], noticesCursor: 4 });
  bindLocalProject(account(), ownerProject, 'desk');
  const live = { id: 'share-1', title: 'Pricing copy' };
  account().transport = async () => ({ status: 200, body: { data: [live] } });
  await user.click(await needs().findByText('Shared session'));
  await waitFor(() => expect(useFollowedShare.getState().followed).toEqual({ localId: 'desk', share: live }));
  expect(screen.queryByText('Olivia shared it with you')).toBeNull();
});

it('says so when the session is no longer shared', async () => {
  const told = vi.spyOn(mfToast, 'info').mockImplementation(() => undefined);
  const user = userEvent.setup();
  renderHome();
  await share({ notices: [notice()], noticesCursor: 4 });
  bindLocalProject(account(), ownerProject, 'desk');
  account().transport = async () => ({ status: 200, body: { data: [] } });
  await user.click(await needs().findByText('Shared session'));
  await waitFor(() => expect(told).toHaveBeenCalledWith('Olivia stopped sharing this session'));
  expect(screen.queryByText('Olivia shared it with you')).toBeNull();
});

it('keeps projects and tasks on screen when Cloud answers that nothing changed', async () => {
  renderHome();
  await share({ issues: [mine()] });
  await screen.findByRole('list', { name: 'Needs you' });
  const cloud = asked();
  cloud.mockResolvedValueOnce({ unchanged: true, revision: 'r1', noticesCursor: 0, projectRevisions: {} });
  await update({});
  expect(cloud).toHaveBeenLastCalledWith({ revision: 'r1', since: 0 });
  expect(needs().getByText('Finalize launch brief')).toBeVisible();
  cloud.mockResolvedValueOnce({ ...workspaceAnswer({ projects: [ownerProject] }), revision: 'r2' });
  await update({});
  await act(async () => undefined);
  expect(screen.queryByText('Finalize launch brief')).toBeNull();
});
