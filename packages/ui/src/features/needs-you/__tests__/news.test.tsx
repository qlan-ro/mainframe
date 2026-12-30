import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { CloudNotice } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';
import { mfToast } from '@/lib/toast';
import { useProjectsStore } from '@/store/projects';
import { useFollowedShare } from '../../branch-view/navigation';
import { useCloudAccount } from '../../cloud/account';
import { SharedIssues } from '../../cloud/SharedWork';
import { bindLocalProject } from '../../cloud/workspace';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { ProjectIssues } from '../../cloud-team/ProjectIssues';
import { ownerProject, sampleIssue, workspaceAnswer } from '../../cloud-team/__tests__/fixtures';
import { mine, published, renderHome, share, shares, update } from '../../my-work/__tests__/home-overview-harness';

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
const news = () => within(screen.getByTestId('news'));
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
  expect(await news().findByText('Olivia shared it with you')).toBeVisible();
  const cloud = asked();
  cloud.mockResolvedValue(workspaceAnswer({ projects: [ownerProject], issues: [mine()], noticesCursor: 4 }));
  unmount();
  renderHome();
  await waitFor(() => expect(cloud).toHaveBeenCalled());
  expect(cloud).toHaveBeenLastCalledWith({ revision: undefined, since: 4 });
  expect(await news().findByText('Olivia shared it with you')).toBeVisible();
  await user.click(news().getByRole('button', { name: 'Dismiss Pricing copy' }));
  expect(screen.queryByTestId('news')).toBeNull();
  expect(within(screen.getByTestId('needs-you')).getByText('Finalize launch brief')).toBeVisible();
});

it('lists news apart from what waits for an answer, and counts exactly the rows that wait', async () => {
  renderHome();
  const notices = [notice(), notice({ id: 5, kind: 'artifact', itemId: 'guide' })];
  await share(
    { notices, noticesCursor: 5, issues: [mine(), mine({ id: 'second', title: 'Check the prices' })] },
    { [ownerProject.id]: [published(ownerProject, 'guide', 'Brand guide', 20)] },
  );
  expect(await news().findByText('Olivia published it')).toBeVisible();
  expect(news().getAllByRole('listitem')).toHaveLength(2);
  const needs = within(screen.getByTestId('needs-you'));
  expect(needs.getAllByRole('listitem')).toHaveLength(2);
  expect(needs.getByText('2')).toBeVisible();
});

it('says that access to a project ended, and leaves the row until it is dismissed', async () => {
  vi.spyOn(mfToast, 'info').mockImplementation(() => undefined);
  const user = userEvent.setup();
  renderHome();
  await share({});
  await update({ projects: [] });
  expect(await news().findByText('You no longer have access')).toBeVisible();
  const dismiss = news().getByRole('button', { name: 'Dismiss Northwind' });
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
  await user.click(await news().findByText('Pricing copy'));
  await waitFor(() => expect(useFollowedShare.getState().followed).toEqual({ localId: 'desk', share: shares[0] }));
  expect(screen.queryByText('Olivia shared it with you')).toBeNull();
});

it('opens the task a teammate finished, and its rows go once its comments are read', async () => {
  const user = userEvent.setup();
  renderHome();
  const about = { itemId: sampleIssue.id };
  const notices = [notice({ ...about, kind: 'done' }), notice({ ...about, id: 5, kind: 'comment' })];
  const issue = { ...sampleIssue, status: 'done' as const };
  await share({ notices, noticesCursor: 5, issues: [issue] });
  bindLocalProject(account(), ownerProject, 'desk');
  useProjectsStore.setState({ listed: true });
  expect(await news().findByText('Olivia commented on it')).toBeVisible();
  await user.click(news().getByText('Olivia finished it'));
  render(
    <DaemonPortProvider port={42231}>
      <SharedIssues localId="desk">{() => null}</SharedIssues>
    </DaemonPortProvider>,
  );
  expect(await screen.findByTestId('cloud-issues-comments')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('Olivia finished it')).toBeNull());
  expect(screen.queryByText('Olivia commented on it')).toBeNull();
});

it('shows a comment that arrives while its task is open, and clears its row', async () => {
  renderHome();
  await share({ issues: [sampleIssue] });
  const comment = {
    id: 'c-1',
    issueId: sampleIssue.id,
    authorId: from.membershipId,
    body: 'Ready on Friday?',
    createdAt: sampleIssue.updatedAt,
  };
  const comments = vi.spyOn(account().api, 'comments').mockResolvedValueOnce([]).mockResolvedValue([comment]);
  render(
    <ProjectIssues
      api={account().api}
      project={ownerProject}
      issues={[sampleIssue]}
      onChanged={vi.fn()}
      openIssueId={sampleIssue.id}
    />,
  );
  await waitFor(() => expect(screen.queryByText('Loading comments…')).toBeNull());
  expect(screen.queryByText('Ready on Friday?')).toBeNull();
  await update({ notices: [notice({ itemId: sampleIssue.id, kind: 'comment' })], noticesCursor: 4 });
  expect(await screen.findByText('Ready on Friday?')).toBeVisible();
  expect(screen.queryByText('Olivia commented on it')).toBeNull();
  expect(comments).toHaveBeenCalledTimes(2);
});

it('says so when the session is no longer shared', async () => {
  const told = vi.spyOn(mfToast, 'info').mockImplementation(() => undefined);
  const user = userEvent.setup();
  renderHome();
  await share({ notices: [notice()], noticesCursor: 4 });
  bindLocalProject(account(), ownerProject, 'desk');
  const row = await news().findByText('Pricing copy');
  shares.length = 0;
  await user.click(row);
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
  expect(within(screen.getByTestId('needs-you')).getByText('Finalize launch brief')).toBeVisible();
  cloud.mockResolvedValueOnce({ ...workspaceAnswer({ projects: [ownerProject] }), revision: 'r2' });
  await update({});
  await act(async () => undefined);
  expect(screen.queryByText('Finalize launch brief')).toBeNull();
});
