import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCloudApi } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useCloudAccount, type Account } from '../../cloud/account';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { JAMES, makeShare, makeWaiting, OLIVIA, SAM } from '../../shared-sessions/__tests__/fixtures';
import { BranchList } from '../BranchList';
import { closeShareDialog, stopFollowing, useFollowedShare } from '../navigation';
import { BranchHost } from '../ShareBranch';
import { useShareAction } from '../use-share-action';
import { delayStatus, fakeCloud } from './fake-cloud';

const world = vi.hoisted(() => ({ account: null as unknown }));
const thread = { id: 'chat-secret', remoteId: 'chat-secret', status: 'regular', title: 'Launch copy' };
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) =>
    select({ threads: { threadItems: [{ ...thread, custom: { projectId: 'local-p' } }] } }),
}));
vi.mock('../../cloud/workspace', () => {
  const project = { id: 'proj-northwind', name: 'Northwind', membershipId: 'mem-james' };
  return {
    holdsSeat: () => true,
    useSharedWork: (id?: string) => ({
      account: world.account,
      snapshot: { projects: [project], issues: [] },
      project: id === 'local-p' ? project : undefined,
    }),
    hasLocalBinding: () => false,
    linkedCopies: () => new Map(),
  };
});

function ShareIcon() {
  const { label, state, run } = useShareAction('chat-secret');
  return (
    <button data-testid="icon" aria-pressed={state.kind === 'shared'} onClick={run}>
      {label}
    </button>
  );
}

function open(cloud: ReturnType<typeof fakeCloud>) {
  const signal = new AbortController().signal;
  const { transport } = cloud;
  const account = { profile: { id: 'acc-james' }, api: createCloudApi(transport), transport, signal } as Account;
  world.account = account;
  useCloudAccount.setState({ account });
  vi.stubGlobal('fetch', cloud.fetchWorker);
  render(
    <DaemonPortProvider port={0}>
      <ShareIcon />
      <BranchList localId="local-p" />
      <BranchHost />
    </DaemonPortProvider>,
  );
  return userEvent.setup();
}

async function shareWith(user: ReturnType<typeof userEvent.setup>, ...choices: string[]) {
  await user.click(screen.getByTestId('icon'));
  for (const choice of choices) await user.click(await screen.findByTestId(choice));
  await user.click(screen.getByTestId('share-submit'));
}

const closed = () => waitFor(() => expect(screen.queryByTestId('share-dialog')).toBeNull());

beforeEach(() => localStorage.clear());
afterEach(() => {
  closeShareDialog();
  stopFollowing();
  useCloudAccount.setState({ account: null });
  vi.unstubAllGlobals();
});

it('waits for the worker even when Cloud already lists the share', async () => {
  const cloud = fakeCloud([makeShare({ id: 'mine', sourceId: 'elsewhere', audience: 'project' })]);
  cloud.worker.published.push('elsewhere');
  const release = delayStatus(cloud);
  const user = open(cloud);
  await screen.findByTestId('shared-session-row-mine');
  await user.click(screen.getByTestId('icon'));
  await screen.findByTestId('share-dialog');
  release();
  expect(screen.queryByTestId('share-submit')).toBeNull();
  await screen.findByTestId('share-stop');
  await user.click(screen.getByTestId('share-audience-selected'));
  await user.click(screen.getByTestId('share-member-mem-sam'));
  cloud.worker.offline = true;
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(screen.getByTestId('share-member-mem-sam')).toBeChecked();
  await user.click(screen.getByTestId('share-stop'));
  await waitFor(() => expect(cloud.shares[0]?.revoked).toBe(true));
});

it('shares with chosen people, shows it on the icon, and never tells Cloud which chat it is', async () => {
  const cloud = fakeCloud();
  const user = open(cloud);
  await user.click(screen.getByTestId('icon'));
  expect(await screen.findByTestId('share-access')).toHaveTextContent('Only you can see this session.');
  expect(screen.getByTestId('share-submit')).toHaveAttribute('aria-disabled', 'true');
  await user.click(screen.getByTestId('share-audience-selected'));
  expect(screen.getByTestId('share-submit')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByTestId(`share-member-${JAMES.membershipId}`)).toBeNull();
  await user.click(screen.getByTestId(`share-member-${OLIVIA.membershipId}`));
  await user.click(screen.getByTestId('share-submit'));
  await closed();

  expect(screen.getByRole('button', { name: 'Shared with Olivia', pressed: true })).toBeVisible();
  expect(cloud.worker.published).toEqual([cloud.shares[0]!.sourceId]);
  expect(JSON.stringify(cloud.requests)).not.toContain('chat-secret');
});

it('leaves the title to the worker after publication', async () => {
  const cloud = fakeCloud();
  const user = open(cloud);
  await user.click(screen.getByTestId('icon'));
  expect(await screen.findByTestId('share-title-note')).toHaveTextContent(
    'Only viewers see the session’s title in their lists. Mainframe Cloud keeps the title until you stop sharing',
  );
  await user.click(screen.getByTestId('share-audience-project'));
  await user.click(screen.getByTestId('share-submit'));
  await closed();
  expect(JSON.stringify(cloud.requests)).not.toContain('Launch copy');
});

it('keeps a placeholder title from Cloud and tells the owner what viewers see instead', async () => {
  const cloud = fakeCloud();
  cloud.worker.title = null;
  const user = open(cloud);
  await user.click(screen.getByTestId('icon'));
  await waitFor(() => expect(screen.getByTestId('share-title-note')).toHaveTextContent('viewers see “Shared session”'));
  await user.click(screen.getByTestId('share-audience-project'));
  await user.click(screen.getByTestId('share-submit'));
  await closed();
  expect(cloud.shares).toHaveLength(1);
  expect(JSON.stringify(cloud.requests)).not.toContain('Launch copy');
});

it('lists sessions by title, with whose each one is', async () => {
  const titled = makeShare({ id: 'theirs', ownerId: OLIVIA.membershipId, title: 'Pricing copy' });
  open(fakeCloud([titled, makeShare({ id: 'mine', audience: 'project', title: 'Release notes' })]));
  expect(await screen.findByTestId('shared-session-row-theirs')).toHaveTextContent('Pricing copyOlivia · Read-only');
  expect(screen.getByTestId('shared-session-row-mine')).toHaveTextContent('Release notesWith the whole project');
});

it('shows who has access, changes it and stops sharing from the same dialog', async () => {
  const cloud = fakeCloud();
  const user = open(cloud);
  await shareWith(user, 'share-audience-selected', `share-member-${OLIVIA.membershipId}`);
  await closed();

  await user.click(screen.getByTestId('icon'));
  expect(await screen.findByTestId('share-access')).toHaveTextContent('Olivia can read this session.');
  expect(screen.getByTestId('share-submit')).toHaveAttribute('aria-disabled', 'true');
  await user.click(screen.getByTestId(`share-member-${SAM.membershipId}`));
  await user.click(screen.getByTestId('share-submit'));
  await closed();
  expect(screen.getByTestId('icon')).toHaveTextContent('Shared with Olivia and Sam');
  expect(cloud.shares).toHaveLength(1);

  await user.click(screen.getByTestId('icon'));
  await user.click(await screen.findByTestId('share-stop'));
  await closed();
  expect(cloud.shares[0]!.revoked).toBe(true);
  expect(cloud.worker.stopped).toEqual([cloud.shares[0]!.sourceId]);
  expect(screen.getByRole('button', { name: 'Share…', pressed: false })).toBeVisible();
});

it('shares again after a failed attempt was revoked, under a new request', async () => {
  const cloud = fakeCloud();
  cloud.worker.refusals = [503];
  const user = open(cloud);
  await shareWith(user, 'share-audience-project');
  expect(await screen.findByTestId('share-error')).toHaveTextContent('Couldn’t verify this share.');

  await user.click(screen.getByTestId('share-submit'));
  await closed();
  expect(cloud.shares.map((share) => share.revoked ?? false)).toEqual([true, false]);
  expect(cloud.worker.published).toEqual([cloud.shares[1]!.sourceId]);
});

it('shares a session that keeps getting new messages while it is being published', async () => {
  const cloud = fakeCloud();
  cloud.worker.refusals = [409, 409];
  const user = open(cloud);
  await shareWith(user, 'share-audience-project');
  await closed();
  expect(cloud.worker.published).toHaveLength(1);
});

it('shows the current access instead of overwriting a change made elsewhere', async () => {
  const cloud = fakeCloud();
  const user = open(cloud);
  await shareWith(user, 'share-audience-project');
  await closed();
  await user.click(screen.getByTestId('icon'));
  await user.click(await screen.findByTestId('share-audience-selected'));
  await user.click(screen.getByTestId(`share-member-${SAM.membershipId}`));
  Object.assign(cloud.shares[0]!, { audience: 'selected', membershipIds: [OLIVIA.membershipId], revision: 2 });
  await user.click(screen.getByTestId('share-submit'));

  expect(await screen.findByTestId('share-error')).toHaveTextContent('Someone changed who has access.');
  expect(screen.getByTestId('share-access')).toHaveTextContent('Olivia can read this session.');
  expect(screen.getByTestId(`share-member-${SAM.membershipId}`)).not.toBeChecked();
  expect(cloud.shares[0]!.membershipIds).toEqual([OLIVIA.membershipId]);
});

it('offers another try when Cloud can’t say who has access', async () => {
  const cloud = fakeCloud();
  cloud.setDown(true);
  const user = open(cloud);
  await user.click(screen.getByTestId('icon'));
  await screen.findByTestId('share-load-error');
  expect(screen.queryByTestId('share-submit')).toBeNull();
  cloud.setDown(false);
  await user.click(screen.getByTestId('share-load-retry'));
  expect(await screen.findByTestId('share-access')).toBeVisible();
});

it('shows a session shared from another device as shared, and stops it', async () => {
  const cloud = fakeCloud([makeShare({ id: 'mine', sourceId: 'elsewhere', audience: 'project' })]);
  cloud.worker.published.push('elsewhere');
  const user = open(cloud);
  await user.click(await screen.findByRole('button', { name: 'Shared with the whole project', pressed: true }));
  await user.click(await screen.findByTestId('share-stop'));
  await closed();
  expect(cloud.shares[0]!.revoked).toBe(true);
  expect(await screen.findByRole('button', { name: 'Share…', pressed: false })).toBeVisible();
});

it('stops a share whose chat this device no longer knows, and follows a teammate’s', async () => {
  const theirs = makeShare({ id: 'theirs', ownerId: OLIVIA.membershipId, audience: 'project' });
  const cloud = fakeCloud([makeShare({ id: 'mine', audience: 'project' }), theirs]);
  const user = open(cloud);
  await user.click(await screen.findByRole('button', { name: /Olivia’s session/ }));
  expect(useFollowedShare.getState().followed).toMatchObject({ localId: 'local-p', share: { id: 'theirs' } });

  await user.click(screen.getByRole('button', { name: /Your session/ }));
  await user.click(await screen.findByTestId('share-stop'));
  await waitFor(() => expect(screen.queryByTestId('shared-session-row-mine')).toBeNull());
  expect(screen.getByTestId('shared-session-row-theirs')).toBeVisible();
});

it('counts sharing as stopped when the worker told Cloud first', async () => {
  const cloud = fakeCloud([makeShare({ id: 'mine', audience: 'project' })]);
  const user = open(cloud);
  await user.click(await screen.findByRole('button', { name: /Your session/ }));
  await screen.findByTestId('share-stop');
  cloud.shares[0]!.revoked = true;
  await user.click(screen.getByTestId('share-stop'));
  await closed();
  expect(cloud.worker.stopped).toEqual([cloud.shares[0]!.sourceId]);
});

it('names each reader’s new device in the Share dialog, and lets it in once the owner trusts it', async () => {
  const cloud = fakeCloud([makeShare({ id: 'mine', audience: 'project' })]);
  const other = { userId: SAM.id, membershipId: SAM.membershipId };
  cloud.worker.waiting = [
    makeWaiting(),
    makeWaiting({ ...other, publicKey: 'another-session', sourceId: 'branch_other' }),
    makeWaiting({ ...other, publicKey: 'followed-by-me', role: 'owner' }),
  ];
  const user = open(cloud);
  await user.click(await screen.findByRole('button', { name: /Your session/ }));
  expect(await screen.findByTestId(`device-waiting-${OLIVIA.membershipId}`)).toHaveTextContent(
    'Olivia’s new device can’t open your shared session until you trust it.',
  );
  expect(screen.queryByTestId(`device-waiting-${SAM.membershipId}`)).toBeNull();

  await user.click(screen.getByTestId(`device-check-${OLIVIA.membershipId}`));
  expect(screen.getByRole('alertdialog', { name: 'Trust Olivia’s device?' })).toHaveTextContent('10000');
  expect(cloud.worker.waiting).toHaveLength(3);
  await user.click(screen.getByTestId('device-trust-confirm'));
  await waitFor(() => expect(screen.queryByTestId(`device-waiting-${OLIVIA.membershipId}`)).toBeNull());
  expect(cloud.worker.waiting).toHaveLength(2);
  expect(screen.getByTestId('share-dialog')).toBeVisible();
});

it.each([true, false])('names excluded members with projectWide=%s', async (projectWide) => {
  const access = await import('../../project-workers/workspace-access');
  const live = vi.spyOn(access, 'liveWorkspace').mockReturnValue({
    projectId: 'proj-northwind',
    projectWide,
    grantedMembershipIds: [OLIVIA.membershipId],
  } as never);
  try {
    const user = open(fakeCloud());
    await user.click(screen.getByTestId('icon'));
    await screen.findByTestId('share-access');
    expect(screen.getByText(/members with access to this server/i)).toBeVisible();
    await user.click(screen.getByTestId('share-audience-selected'));
    expect(screen.getByText(/Sam.*access/i)).toBeVisible();
  } finally {
    live.mockRestore();
  }
});
