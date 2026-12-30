/** The project owner makes a bot for the team in the same form as a private one. */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  createCloudApi,
  type CloudProject,
  type CloudRequest,
  type CloudTransport,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import { signOutOfCloud, useCloudAccount } from '@/features/cloud/account';
import { bindLocalProject, refreshCloud } from '@/features/cloud/workspace';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { bot, directory, fake } from './home-harness';
import { resetBotDirectories } from '../bot-directory';
import { NewBotDialog } from '../NewBotDialog';
import { useProjectSettings } from '../project-settings-store';

vi.mock('@/store/adapters', async (original) => ({
  ...(await original<typeof import('@/store/adapters')>()),
  useAdapters: () => [{ id: 'codex', name: 'Codex', installed: true }],
}));

const project: CloudProject = {
  id: 'northwind',
  name: 'Northwind',
  membershipId: 'james',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};
const members = [
  { id: 'u1', name: 'James', membershipId: 'james', role: 'owner' },
  { id: 'u2', name: 'Olivia', membershipId: 'olivia', role: 'member' },
];
const worker = (name: string, workspaceId: string | null = 'ws') => ({
  id: name.split(' ')[0],
  projectId: 'northwind',
  name,
  projectWide: true,
  publicId: 'public',
  retiredAt: null,
  workspaceId,
  revision: 1,
});
let posts: CloudRequest[] = [];
let offline = false;
const close = vi.fn();

/** Opens the form with the project's workers being `workers`. `answer` replies to each request to create a bot. */
async function openForm(workers: object[], answer: (attempt: number) => unknown = () => ({ id: 'shop' })) {
  const transport: CloudTransport = async (request) => {
    if (offline) throw new TypeError('Network down');
    if (request.method === 'POST') {
      posts.push(request);
      return { status: 200, body: { data: await answer(posts.length) } };
    }
    const answers: Record<string, unknown> = {
      workspace: { projects: [project], issues: [], invitations: [] },
      members,
      workers,
    };
    return { status: 200, body: { data: answers[request.path.split('/').pop()!] ?? [] } };
  };
  const signal = new AbortController().signal;
  const account = { profile: { id: 'u1', name: 'James' }, api: createCloudApi(transport), signal, transport };
  useCloudAccount.setState({ account });
  bindLocalProject(account, project, 'p');
  await act(() => refreshCloud());
  render(
    <DaemonPortProvider port={42231}>
      <NewBotDialog id="p" close={close} />
    </DaemonPortProvider>,
  );
  await userEvent.type(screen.getByTestId('bot-name'), 'Shop reviewer');
  await userEvent.type(screen.getByTestId('bot-instructions'), 'Check prices.');
}
const everyone = (name: string) => screen.findByRole('radio', { name: new RegExp(`^Everyone with access to ${name}`) });

beforeEach(() => {
  posts = [];
  offline = false;
  fake.list.mockResolvedValue({ ...directory, bots: [] });
  fake.create.mockResolvedValue({ ...bot, id: 'shop' });
});
afterEach(() => {
  cleanup();
  useProjectSettings.getState().close();
  signOutOfCloud();
  resetBotDirectories();
  resetHostForTesting();
  vi.clearAllMocks();
});

it('creates a shared bot in one request, and retries it without making a second one', async () => {
  await openForm([worker('Shop server'), worker('Idle server', null)], (attempt) => {
    if (attempt === 1) throw new TypeError('Network down');
    return { id: 'shop' };
  });
  await userEvent.click(await everyone('Shop server'));
  expect(await screen.findByText(/^Right now that’s Olivia\. They can all read every chat with it/)).toBeVisible();
  expect(screen.queryByRole('radio', { name: 'All my projects' })).toBeNull();
  expect(screen.getByTestId('bot-setup')).toHaveTextContent('Codex · Shop server · No skills');
  await userEvent.click(screen.getByTestId('bot-setup'));
  expect(screen.getByRole('combobox', { name: 'Runs on' })).toHaveTextContent('Shop server');
  await userEvent.click(screen.getByTestId('bot-create'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Network down');
  expect(close).not.toHaveBeenCalled();
  await userEvent.click(screen.getByTestId('bot-create'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const [first, second, ...more] = posts;
  expect(more).toEqual([]);
  expect(first).toMatchObject({
    path: '/v1/projects/northwind/shared-bots',
    body: {
      workerId: 'Shop',
      name: 'Shop reviewer',
      instructions: 'Check prices.',
      skills: [],
      adapterId: 'codex',
      model: null,
    },
  });
  expect(second).toEqual(first);
  expect(fake.create).not.toHaveBeenCalled();
});

it('stays a bot for everyone while Cloud is away', async () => {
  await openForm([worker('Shop server')]);
  await userEvent.click(await everyone('Shop server'));
  offline = true;
  await act(() => refreshCloud());
  expect(screen.getByTestId('cloud-away')).toBeVisible();
  await userEvent.click(screen.getByTestId('bot-create'));
  expect(await screen.findByText('Network down')).toBeVisible();
  expect(await everyone('Shop server')).toBeChecked();
  expect(fake.create).not.toHaveBeenCalled();
});

it('keeps a bot private unless the owner says otherwise', async () => {
  await openForm([worker('Shop server')]);
  await everyone('Shop server');
  expect(screen.getByRole('radio', { name: /^Only you/ })).toBeChecked();
  await userEvent.click(screen.getByTestId('bot-create'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(fake.create).toHaveBeenCalledOnce();
  expect(posts).toEqual([]);
});

const viaSsh = /box can’t run shared bots yet, because Mainframe set it up over SSH/;
function installedOverSsh(cloudWorkerId: string) {
  const list = async () => [{ workerId: 'native', cloudWorkerId }];
  setHostForTesting(Object.assign(new FakeHostBridge(), { personalWorkers: { list } }) as never);
}

it('leaves out a worker this Mac installed over SSH, and says why', async () => {
  installedOverSsh('box');
  await openForm([worker('studio'), worker('box')]);
  await userEvent.click(screen.getByTestId('bot-setup'));
  await userEvent.click(await everyone('studio'));
  expect(screen.getByText(viaSsh)).toBeVisible();
  await userEvent.click(screen.getByRole('combobox', { name: 'Runs on' }));
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['studio']);
});

it.each([
  ['has no worker', [], /this project has none that can run bots yet/],
  ['has only one installed over SSH', [worker('box')], viaSsh],
])('says what a shared bot needs when the project %s, and goes there', async (_, workers, reason) => {
  installedOverSsh('box');
  fake.list.mockResolvedValue(directory);
  fake.open.mockResolvedValue({ id: 'home' });
  await openForm(workers);
  expect(await screen.findByText(reason)).toBeVisible();
  expect(await everyone('a project worker')).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Open Workers' }));
  expect(close).not.toHaveBeenCalled();
  act(() => useConfirmBridge.getState().resolve(true));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  await waitFor(() => expect(useProjectSettings.getState()).toMatchObject({ projectId: 'p', tab: 'workers' }));
  expect(fake.open).toHaveBeenLastCalledWith('home', expect.any(Function));
});
