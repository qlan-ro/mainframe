import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useProjectsStore } from '@/store/projects';
import { useUnreadStore } from '@/store/unread-store';
import { closeShareDialog, useShareRequest } from '../../branch-view/navigation';
import { useCloudAccount } from '../../cloud/account';
import { bindLocalProject, CloudSync } from '../../cloud/workspace';
import { oliviaMember, ownerProject, sampleComment } from '../../cloud-team/__tests__/fixtures';
import { fake, mine, share, shares, update } from '../../my-work/__tests__/home-overview-harness';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { makeShare } from '../../shared-sessions/__tests__/fixtures';
import { ProjectOverview } from '../ProjectOverview';

vi.mock('@/features/chat/runtime/chat-extras', async (original) => ({
  ...(await original<typeof import('@/features/chat/runtime/chat-extras')>()),
  useChatExtrasSelector: () => undefined,
}));

const directory = {
  revision: 1,
  projectInstructions: '',
  myInstructions: '',
  bots: [],
  removed: [],
  coordinatorRevision: 0,
};
const thread = (id: string, title: string, custom: object) => ({
  id,
  remoteId: id,
  status: 'regular',
  title,
  custom: { projectId: 'desk', adapterId: 'claude', updatedAt: Date.now(), ...custom },
});
const activity = () => within(screen.getByTestId('project-activity')).getAllByRole('listitem');
const unfoldActivity = async () => userEvent.click(await screen.findByTestId('project-activity-show-all'));

afterEach(() => useUnreadStore.setState({ unread: new Set() }));

const show = () =>
  render(
    <DaemonPortProvider port={42231}>
      <TooltipProvider>
        <CloudSync />
        <ProjectOverview project={useProjectsStore.getState().projects[0]!} directory={directory} conversation="home" />
      </TooltipProvider>
    </DaemonPortProvider>,
  );

async function openProject(answer: Parameters<typeof share>[0]) {
  show();
  await share(answer);
  bindLocalProject(useCloudAccount.getState().account!, ownerProject, 'desk');
  await update({});
}

it('lists a shared session once, as unread news, and nowhere on the page once it is dismissed', async () => {
  const user = userEvent.setup();
  shares.splice(0, 1, makeShare({ ownerId: oliviaMember.membershipId, title: 'Pricing copy' }));
  await openProject({
    issues: [mine()],
    noticesCursor: 4,
    notices: [
      {
        id: 4,
        kind: 'session',
        projectId: ownerProject.id,
        itemId: 'share-1',
        from: { membershipId: oliviaMember.membershipId, name: 'Olivia' },
        createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      },
    ],
  });
  const row = await screen.findByTestId('news-shared-4');
  expect(row).toHaveTextContent(/Pricing copy.*Olivia shared it with you.*2h.*Unread/);
  expect(within(screen.getByTestId('project-activity')).queryByRole('listitem')).toBeNull();
  await waitFor(() => expect(screen.getByTestId('project-activity-show-all')).toHaveTextContent('Show all 2'));
  await unfoldActivity();
  expect(activity()).toHaveLength(2);
  expect(screen.getAllByText(/Pricing copy/)).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Dismiss Pricing copy' }));
  expect(screen.queryByText(/Pricing copy/)).toBeNull();
  expect(activity().map((entry) => entry.textContent)).not.toContainEqual(expect.stringContaining('Pricing'));
});

it('puts failed sessions before new answers and marks only what the person has not seen', async () => {
  fake.threads = [
    thread('answer', 'Reconcile the export', {}),
    thread('seen', 'Raise the rate limit', { failedAt: '2026-12-26T09:00:00Z' }),
  ];
  useUnreadStore.setState({ unread: new Set(['answer']) });
  await openProject({ issues: [mine()] });
  const rows = within(await screen.findByTestId('news')).getAllByRole('listitem');
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Raise the rate limitFailed(?!.*Unread)/),
    expect.stringMatching(/^Reconcile the exportclaude answered.*Unread$/),
  ]);
});

it('quotes the latest comment on a task in one row', async () => {
  await openProject({ issues: [mine()] });
  await unfoldActivity();
  const comment = await screen.findByTestId(`project-activity-comment:${sampleComment.id}`);
  expect(comment).toHaveTextContent(/Olivia commented on Finalize launch brief “Looks good to me\.”/);
});

it.each([
  ['the conversation beside it asks', 'home', 'Nothing else needs you right now.'],
  ['nothing asks', 'other', 'Nothing needs you right now.'],
])('says what is left when %s', async (_when, id, line) => {
  const asks = id === 'home' && { hasPending: true, waitingReason: 'permission' };
  fake.threads = [thread(id, 'Coordinator', { ...asks })];
  show();
  expect(await screen.findByTestId('needs-you')).toHaveTextContent(line);
});

it('opens access management from Overview for a share with no local chat', async () => {
  const owned = makeShare({ id: 'mine', title: 'Release notes', audience: 'project' });
  shares.splice(0, shares.length, owned);
  await openProject({ issues: [mine()] });
  await screen.findByTestId('project-activity');
  await userEvent.click(await screen.findByRole('button', { name: /Manage Release notes/ }));
  expect(useShareRequest.getState().request).toMatchObject({ share: owned, scope: { localId: 'desk' } });
  closeShareDialog();
});

it('offers one retry in Shared sessions and hides the section once no shares are mine', async () => {
  fake.sharesFailed = true;
  shares.splice(0, shares.length, makeShare({ ownerId: oliviaMember.membershipId }));
  await openProject({ issues: [mine()] });
  await screen.findByText('Couldn’t load shared sessions');
  expect(screen.getAllByText('Couldn’t load shared sessions')).toHaveLength(1);
  const section = screen.getByRole('region', { name: 'Shared sessions' });
  fake.sharesFailed = false;
  await userEvent.click(within(section).getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Shared sessions' })).toBeNull());
});
