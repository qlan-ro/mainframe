import { cleanup, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import {
  fakeCloud,
  fakeNetwork,
  fakeServer,
  nativeError,
  press,
  refuse,
  renderWizard,
  reset,
  stepState,
  STUDIO,
  type User,
} from './fixture';
import { options } from '../../settings/panes/shared/select-test';
import { useCloudAccount } from '../../cloud/account';
import { bindLocalProject } from '../../cloud/workspace';
import { useOwnedProjects } from '../owned-projects';
import { AddRemoteDialog, SetupWizard } from '../WorkerSetupHost';

beforeAll(async () => void (await Promise.all([SetupWizard.load(), AddRemoteDialog.load()])));

const session = vi.hoisted(() => ({ open: vi.fn(async (_: unknown) => {}) }));
vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({
  useOpenNewThreadDraft: () => session.open,
}));

const LAB = { ...STUDIO, id: 'lab', name: 'Lab', membershipId: 'm-lab' };
const GUEST = { ...STUDIO, id: 'guest', name: 'Guest', membershipId: 'm-guest', role: 'member' as const };
const WORKERS = '/v1/projects/studio/workers';
const ADDRESS = 'https://6d792d7370616365.workers.example';
let network: ReturnType<typeof fakeNetwork>;

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example');
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', 'https://cloud.example.com');
  network = fakeNetwork();
});
afterEach(() => {
  reset();
  cleanup();
  resetHostForTesting();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  session.open.mockClear();
});

async function begin(projects = [STUDIO]) {
  const cloud = fakeCloud(projects);
  await cloud.sync(projects);
  return cloud;
}
async function setUpOverSsh(user: User) {
  await user.type(screen.getByLabelText('Server'), 'dev@box');
  await user.type(screen.getByLabelText('Name'), 'Build box');
  await press(user, 'Set up worker');
}
async function addPrepared(user: User) {
  await user.click(screen.getByRole('radio', { name: /already set up/ }));
  await user.type(screen.getByLabelText('Public worker ID'), 'build-public');
  await user.type(screen.getByLabelText('Name'), 'Build box');
  await press(user, 'Add worker');
}

it.each([
  ['signed out', undefined, undefined],
  ['a member of someone else’s project', [GUEST], undefined],
  ['the owner of a project', [GUEST, STUDIO], ['studio']],
])('offers a project worker only to %s', async (_name, projects, offered) => {
  fakeServer();
  if (projects) await begin(projects);
  const { result } = renderHook(() => useOwnedProjects());
  expect(result.current?.projects.map((p) => p.id)).toEqual(offered);
});

it('installs over SSH, registers for the owner only, and starts their workspace', async () => {
  const { workers } = fakeServer();
  const cloud = await begin([STUDIO, LAB, GUEST]);
  const user = renderWizard();
  expect(screen.getByRole('combobox', { name: 'Who can use it' })).toHaveTextContent('Only me');
  const offered = options('Who can use it');
  expect(offered.map((option) => option.textContent)).toEqual(['Only me', 'Studio', 'Lab']);
  fireEvent.click(offered[1]!);
  expect(screen.getByRole('checkbox', { name: 'Codex' })).toBeChecked();
  await setUpOverSsh(user);

  expect(await screen.findByText('Build box is ready')).toBeVisible();
  const publicId = workers.checkServer.mock.lastCall![2]!;
  expect(publicId).toMatch(/^[0-9a-f]{32}$/);
  expect(cloud.registrations).toMatchObject([{ name: 'Build box', publicId, projectWide: false }]);
  expect(workers.startWorkspace).toHaveBeenCalledExactlyOnceWith(publicId, {
    projectId: 'studio',
    workerId: 'cloud-worker',
    workspaceId: 'my-space',
    cloudUrl: 'https://cloud.example.com',
  });
  expect(workers.start).not.toHaveBeenCalled();
});

it.each([
  ['register', () => {}, 'Couldn’t confirm that the worker was added'],
  [
    'start',
    (w: ReturnType<typeof fakeServer>['workers']) => w.startWorkspace.mockRejectedValueOnce(nativeError),
    nativeError.message,
  ],
])('a failure at %s resumes there with the same registration', async (step, breakIt, message) => {
  const { workers } = fakeServer();
  const cloud = await begin();
  breakIt(workers);
  if (step === 'register') cloud.state.answer[WORKERS] = () => refuse(503);
  const user = renderWizard({ projectId: 'studio' });
  await setUpOverSsh(user);
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(stepState(step)).toBe('failed');
  cloud.state.answer = {};
  await press(user, 'Retry');
  expect(await screen.findByText('Build box is ready')).toBeVisible();
  expect(workers.install).toHaveBeenCalledOnce();
  expect(new Set(cloud.registrations.map((r) => r.requestId)).size).toBe(1);
});

it('says which address must reach the worker when it can’t be reached', async () => {
  fakeServer();
  await begin();
  network.mockImplementation(async () => {
    throw new TypeError('Failed to fetch');
  });
  const user = renderWizard({ projectId: 'studio' });
  expect(screen.getByText(/needs an HTTPS proxy that forwards the worker’s address/)).toBeVisible();
  await setUpOverSsh(user);
  const alert = await screen.findByRole('alert');
  expect(stepState('check')).toBe('failed');
  expect(alert).toHaveTextContent(
    `Build box didn’t answer. On dev@box, set up an HTTPS proxy that forwards this address to 127.0.0.1:41234, with WebSocket forwarding. The address’s DNS record has to lead to that server. Then retry.${ADDRESS}`,
  );
});

it('says how far a prepared server got, and what to do while it doesn’t answer', async () => {
  fakeServer();
  await begin();
  network.mockImplementation(async () => {
    throw new TypeError('Failed to fetch');
  });
  await addPrepared(renderWizard({ projectId: 'studio' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    `Build box didn’t answer. Check that it is running, then retry.${ADDRESS}`,
  );
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
    'It’s in Studio. What’s left is to check that it answers.',
  );
});

it('stops before registering when the person no longer owns the project', async () => {
  fakeServer();
  const cloud = await begin();
  cloud.state.answer['/v1/projects/studio'] = () => ({ status: 200, body: { data: { ...STUDIO, role: 'member' } } });
  await setUpOverSsh(renderWizard({ projectId: 'studio' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Only the project’s owner');
  expect(cloud.registrations).toEqual([]);
});

it.each([
  ['a refusal', 403, /no longer have permission/],
  ['a taken ID', 409, /already added/],
  ['an invalid registration', 422, /didn’t accept/],
])('a prepared server can be corrected after %s', async (_name, status, message) => {
  const { workers } = fakeServer();
  const cloud = await begin();
  cloud.state.answer[WORKERS] = () => refuse(status);
  const user = renderWizard({ projectId: 'studio' });
  await addPrepared(user);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(message);
  expect(alert).not.toHaveTextContent('raw detail');
  cloud.state.answer = {};
  await press(user, 'Back');
  await user.click(screen.getByRole('checkbox', { name: /future project members/ }));
  await press(user, 'Add worker');
  expect(await screen.findByText('Build box is ready')).toBeVisible();
  const [first, second] = cloud.registrations;
  expect([first, second]).toMatchObject([{ projectWide: true }, { projectWide: false, publicId: 'build-public' }]);
  expect(first!.requestId).not.toBe(second!.requestId);
  expect(workers.checkServer).not.toHaveBeenCalled();
});

it.each([
  ['the project has all the workers it may have', 429, 'worker_limit', 'Remove one before you add another.'],
  ['the project is out of storage', 413, 'project_records_full', 'Delete some shared work first.'],
])('says what to do when %s', async (_name, status, code, message) => {
  fakeServer();
  const cloud = await begin();
  const error = 'Delete some shared work first.';
  cloud.state.answer[WORKERS] = () => ({ status, body: { code, error } });
  await addPrepared(renderWizard({ projectId: 'studio' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
});

it.each([
  ['the role changes', [{ ...STUDIO, role: 'member' as const }]],
  ['the membership is replaced', [{ ...STUDIO, membershipId: 'm-new' }]],
  ['the project is gone', []],
  ['membership can’t be confirmed', undefined],
])('asks again when %s while the questions are open', async (_name, next) => {
  fakeServer();
  const cloud = await begin();
  const user = renderWizard({ projectId: 'studio' });
  expect(screen.getByRole('combobox', { name: 'Who can use it' })).toHaveTextContent('Studio');
  await cloud.sync(next);
  expect(screen.getByRole('alert')).toHaveTextContent(/access to that project changed/);
  await cloud.sync([STUDIO]);
  await user.type(screen.getByLabelText('Server'), 'dev@box');
  await user.type(screen.getByLabelText(/Name/), 'Build box');
  expect(screen.getByRole('button', { name: 'Set up worker' })).toHaveAttribute('aria-disabled', 'true');
});

it('Try it opens the owner’s workspace and a session in its project', async () => {
  fakeServer();
  await begin();
  const answer = network.getMockImplementation()!;
  network.mockImplementation(async (input) =>
    input.endsWith('/api/projects')
      ? Response.json({ success: true, data: [{ id: 'opened-last' }, { id: 'there' }] })
      : answer(input),
  );
  bindLocalProject(useCloudAccount.getState().account!, STUDIO, 'there', 'workspace:my-space');
  const user = renderWizard({ projectId: 'studio' });
  await setUpOverSsh(user);
  await user.click(await screen.findByRole('button', { name: 'Try it' }));
  await waitFor(() =>
    expect(session.open).toHaveBeenCalledExactlyOnceWith({ projectId: 'there', adapterId: 'claude' }),
  );
  expect(screen.getByTestId('active-worker')).toHaveTextContent('Build box');
});

it('takes no web address for a project’s worker, which would be paired for one person only', async () => {
  fakeServer();
  await begin();
  const user = renderWizard({ projectId: 'studio' });
  await user.type(screen.getByLabelText('Server'), 'https://box.example');
  await user.type(screen.getByLabelText('Name'), 'Build box');
  expect(screen.getByLabelText('Server')).toHaveAccessibleDescription(/project’s worker needs an SSH login/);
  expect(screen.getByRole('button', { name: 'Set up worker' })).toHaveAttribute('aria-disabled', 'true');
});

it('without SSH, goes straight to pairing by URL, under this computer’s name', async () => {
  const getInfo = { version: '1', author: '', homedir: '', computerName: 'Alex’s Mac' };
  setHostForTesting(new FakeHostBridge({ app: { getInfo } }));
  const user = renderWizard();
  expect(screen.queryByTestId('worker-setup-dialog')).toBeNull();
  await user.type(screen.getByTestId('daemon-add-url'), 'https://box.example');
  await press(user, 'Verify');
  await user.click(await screen.findByRole('button', { name: 'Continue' }));
  expect(screen.getByLabelText('This Mac’s name on the server')).toHaveValue('Alex’s Mac');
});
