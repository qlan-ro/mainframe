import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudMember, CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useKnownCloud } from '../../cloud/known';
import { runSetup } from '../../worker-setup/run-setup';
import { removeSetup, saveSetup } from '../../worker-setup/setups';
import { RUN } from '../../worker-setup/steps';
import { useSetupView } from '../../worker-setup/view';
import { ProjectWorkers } from '..';

const project: CloudProject = {
  id: 'studio',
  name: 'Studio',
  membershipId: 'owner-live',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};
const member: CloudMember = {
  id: 'account-two',
  name: 'Rae',
  membershipId: 'rae-live',
  role: 'member',
};
const worker: CloudWorker = {
  id: 'build',
  projectId: project.id,
  projectWide: false,
  publicId: 'build-public',
  name: 'Build server',
  workspaceId: 'private-workspace',
  retiredAt: null,
  revision: 3,
  grantedMembershipIds: [member.membershipId],
};
const second = { ...worker, id: 'test', name: 'Test server' };
const path = '/v1/projects/studio/workers';
const grantPath = `${path}/build/grants/rae-live`;
const data = (body: unknown) => ({ status: 200, body: { data: body } });
const error = (status: number, code: string) => ({ status, body: { code, error: 'Request failed' } });

afterEach(cleanup);

type User = ReturnType<typeof userEvent.setup>;
const row = (id = worker.id) => screen.getByTestId(`project-workers-row-${id}`);

async function pick(user: User, item: string) {
  await user.click(await screen.findByRole('button', { name: 'Manage Build server' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}
async function changeAccess(button: string) {
  const user = userEvent.setup();
  await pick(user, 'Access…');
  await user.click(screen.getByRole('button', { name: button }));
  return user;
}
/** Cloud's answers for one worker this person can open, and whether its ticket was given back. */
function opens(more: CloudWorker[] = []) {
  const held = { ticket: false };
  const transport: CloudTransport = async (req) => {
    if (req.path === path) return data([worker, ...more]);
    if (req.path === '/v1/projects/studio/members') return data([member]);
    held.ticket = !req.path.endsWith('/release');
    if (!held.ticket) return data(null);
    const expiresAt = new Date(Date.now() + 300000).toISOString();
    return data({ workspaceId: worker.workspaceId, ticket: 'temporary', expiresAt });
  };
  return { transport, held };
}
const adapters = (...names: string[]) =>
  Response.json({ data: ['Codex', 'Claude Code'].map((name) => ({ name, installed: names.includes(name) })) });

it('shows members only the visible active workers, without roster reads or admin controls', async () => {
  const transport = vi.fn<CloudTransport>().mockResolvedValue(
    data([
      { ...worker, grantedMembershipIds: undefined },
      { ...second, retiredAt: '2026-01-01' },
    ]),
  );
  render(<ProjectWorkers project={{ ...project, role: 'member' }} transport={transport} />);
  expect(await screen.findByText(worker.name)).toBeVisible();
  expect(screen.queryByText(second.name)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add project worker…' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Manage Build server' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Check connection']);
  expect(transport.mock.calls.filter(([req]) => req.path.endsWith('/members'))).toEqual([]);
});

it.each([
  ['the owner to add one', 'owner', /^No project workers yet\. Add a server/],
  ['a member whom to ask', 'member', /^There is no project worker you can use\..* Ask Olivia to add one/],
] as const)('tells %s when the list is empty', async (_, role, message) => {
  const olivia = { ...member, name: 'Olivia', role: 'owner' as const };
  useKnownCloud.setState({ known: { members: { [project.membershipId]: { list: [olivia] } } } as never });
  render(<ProjectWorkers project={{ ...project, role }} transport={async () => data([])} />);
  expect(await screen.findByTestId('project-workers-empty')).toHaveTextContent(message);
  useKnownCloud.setState({ known: null });
});

it('says who can use a worker, and that a member with access still needs their workspace started', async () => {
  const me = { ...member, id: 'account-one', name: 'Olivia', membershipId: 'owner-live', role: 'owner' as const };
  const lee = { ...member, name: 'Lee', membershipId: 'lee-live' };
  const mine = { ...worker, grantedMembershipIds: ['owner-live', 'rae-live'] };
  const workers = [
    mine,
    { ...second, projectWide: true, grantedMembershipIds: ['owner-live', 'rae-live', 'lee-live'] },
  ];
  render(
    <ProjectWorkers
      project={project}
      transport={async (req) => data(req.path === path ? workers : [me, member, lee])}
    />,
  );
  await waitFor(() => expect(row()).toHaveTextContent('You and Rae'));
  expect(row('test')).toHaveTextContent('Everyone in this project');
  await pick(userEvent.setup(), 'Access…');
  const access = (id: string) => screen.getByTestId(`project-workers-member-${id}`);
  expect(access('rae-live')).toHaveTextContent(/Has access\. They can start once their workspace is running/);
  expect(within(access('owner-live')).queryByRole('button')).toBeNull();
  expect(within(access('lee-live')).getByRole('button')).toHaveTextContent('Allow…');
});

it('shows a worker whose setup isn’t finished once, with the way to resume it', async () => {
  const setup = { id: 's1', name: worker.name, project: { id: project.id }, providers: [], done: ['register'] };
  saveSetup({ ...setup, cloudWorker: { id: worker.id, workspaceId: 'private-workspace' } } as never);
  saveSetup({ ...setup, id: 's2', name: 'New box', done: [] } as never);
  try {
    render(<ProjectWorkers project={project} transport={opens().transport} />);
    expect(await screen.findAllByText(worker.name)).toHaveLength(1);
    expect(screen.queryByTestId('project-workers-row-build')).toBeNull();
    for (const id of ['s1', 's2'])
      expect(screen.getByTestId(`worker-setup-unfinished-${id}`)).toHaveTextContent('Setup isn’t finished');
    await userEvent.click(screen.getByRole('button', { name: 'Resume setup of Build server' }));
    expect(useSetupView.getState().view).toEqual({ setupId: 's1' });
  } finally {
    act(() => ['s1', 's2'].forEach(removeSetup));
  }
});

it('keeps the list and the add button in place while a new worker makes it load again', async () => {
  let answer = () => {};
  const workers = vi
    .fn()
    .mockResolvedValueOnce(data([worker]))
    .mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(data([worker, second])))));
  const transport: CloudTransport = async (req) => (req.path === path ? workers() : data([member]));
  render(<ProjectWorkers project={project} transport={transport} />);
  const add = await screen.findByRole('button', { name: 'Add project worker…' });
  add.focus();
  vi.spyOn(RUN, 'register').mockResolvedValue({});
  saveSetup({ id: 's1', name: second.name, project: { id: project.id }, providers: [], done: [] } as never);
  useSetupView.setState({ view: { setupId: 's1' } });
  try {
    await act(async () => void runSetup('s1'));
    await waitFor(() => expect(workers).toHaveBeenCalledTimes(2));
    expect(screen.getByText(worker.name)).toBeVisible();
    expect(add).toHaveFocus();
    await act(async () => answer());
    expect(await screen.findByTestId('project-workers-row-test')).toBeVisible();
  } finally {
    act(() => removeSetup('s1'));
    vi.restoreAllMocks();
  }
});

it('revokes and grants a live membership on one worker, replaying an uncertain request unchanged', async () => {
  const transport = vi.fn<CloudTransport>().mockImplementation(async (req) => {
    if (req.method === 'GET') return data(req.path === path ? [worker, second] : [member]);
    if (req.method === 'POST') return error(503, 'unavailable');
    const writes = transport.mock.calls.filter(([req]) => req.method === 'PUT').length;
    if (writes === 1) throw new Error('Connection interrupted');
    return data({ ...worker, revision: writes + 2, grantedMembershipIds: writes === 2 ? [] : ['rae-live'] });
  });
  render(<ProjectWorkers project={project} transport={transport} />);
  const user = await changeAccess('Remove Rae’s access');
  const dialog = within(screen.getByRole('alertdialog'));
  expect(dialog.getByText(/Shared links they created/)).toBeVisible();
  await user.click(dialog.getByRole('button', { name: 'Remove access' }));
  await user.click(await dialog.findByRole('button', { name: 'Try again' }));
  await user.click(await screen.findByRole('button', { name: 'Allow Rae' }));
  expect(screen.getByRole('alertdialog')).toHaveTextContent(/Whoever runs the server has to start it there before Rae/);
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Allow' }));
  const writes = transport.mock.calls.flat().filter((req) => req.method === 'PUT');
  expect(writes[0]).toMatchObject({
    path: grantPath,
    body: { granted: false, revision: 3, requestId: expect.any(String) },
  });
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[2]).toMatchObject({ path: grantPath, body: { granted: true, revision: 4 } });
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Add project worker…' }));
  expect(useSetupView.getState().view).toEqual({ projectId: 'studio' });
});

it('requires a new review after a stale revision and removes a worker only once it is confirmed', async () => {
  let current = worker;
  const transport = vi.fn<CloudTransport>().mockImplementation(async (req) => {
    if (req.method === 'GET') return data(req.path === path ? [current, second] : [member]);
    if (!req.path.endsWith('/retire')) return error(503, 'unavailable');
    if (current.revision === 3) {
      current = { ...worker, revision: 4 };
      return error(409, 'stale_revision');
    }
    return data({ ...current, retiredAt: '2026-01-01', revision: 5 });
  });
  render(<ProjectWorkers project={project} transport={transport} />);
  const user = userEvent.setup();
  await pick(user, 'Remove from project…');
  const confirm = () => within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove worker' });
  const retired = () => transport.mock.calls.flat().filter((req) => req.path.endsWith('/retire'));
  expect(screen.getByText(/Published project material stays available/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(retired()).toEqual([]);
  await user.keyboard('{Escape}');
  await pick(user, 'Remove from project…');
  await user.click(confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent(/make your change again/);
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(worker.name)).toBeVisible();
  await pick(user, 'Remove from project…');
  await user.click(confirm());
  expect(screen.queryByText(worker.name)).toBeNull();
  expect(screen.getByText(second.name)).toBeVisible();
  const writes = retired();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({ path: `${path}/build/retire`, body: { revision: 4 } });
  expect(writes[1]?.body).not.toMatchObject({ requestId: (writes[0]?.body as { requestId: string }).requestId });
});

it('drops cached owner controls on denial and retries the list', async () => {
  const transport = vi.fn<CloudTransport>().mockImplementation(async (req) => {
    if (req.method !== 'GET') return error(403, 'owner_required');
    return data(req.path === path ? [worker] : [member]);
  });
  render(<ProjectWorkers project={project} transport={transport} />);
  const user = await changeAccess('Remove Rae’s access');
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove access' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/no longer have permission/);
  expect(screen.queryByRole('button', { name: 'Add project worker…' })).toBeNull();
  transport.mockResolvedValue(error(404, 'project_not_found'));
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/no longer have access/);
});

describe('checking', () => {
  beforeEach(() => vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example'));
  afterEach(() => {
    resetHostForTesting();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('asks only this person’s workspace, says in the row when it stops answering, and gives the ticket back', async () => {
    const { transport, held } = opens([{ ...second, workspaceId: null }]);
    const fetcher = vi.fn(async () => adapters('Codex'));
    vi.stubGlobal('fetch', fetcher);
    render(<ProjectWorkers project={{ ...project, role: 'member' }} transport={transport} />);
    const user = userEvent.setup();
    await waitFor(() => expect(row()).toHaveTextContent('Connected'));
    expect(screen.queryByRole('button', { name: 'Manage Test server' })).toBeNull();
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      'https://707269766174652d776f726b7370616365.workers.example/api/adapters',
      expect.objectContaining({
        headers: { Authorization: 'Bearer temporary' },
        redirect: 'error',
        credentials: 'omit',
      }),
    );
    await pick(user, 'Check connection');
    expect(await within(row()).findByText('Installed there: Codex.')).toBeVisible();
    fetcher.mockResolvedValue(new Response(null, { status: 503 }));
    await pick(user, 'Check connection');
    const problem = await within(row()).findByText(/doesn’t answer yet\. Ask the project’s owner/);
    expect(problem).toHaveClass('text-fail');
    expect(row()).toHaveTextContent('Not connected');
    expect(screen.queryByText(/Installed there/)).toBeNull();
    expect(held.ticket).toBe(false);
  });

  it('starts a worker this Mac installed only when the person checks it, and says why when it can’t', async () => {
    let running = false;
    const startWorkspace = vi.fn(async (): Promise<{ gatewayPort: number }> => {
      running = true;
      return { gatewayPort: 41234 };
    });
    const list = async () => [{ workerId: 'native', cloudWorkerId: worker.id }];
    setHostForTesting(Object.assign(new FakeHostBridge(), { personalWorkers: { list, startWorkspace } }) as never);
    vi.stubGlobal('fetch', async () => (running ? adapters('Codex') : new Response(null, { status: 502 })));
    render(<ProjectWorkers project={project} transport={opens().transport} />);
    const user = userEvent.setup();
    await waitFor(() => expect(row()).toHaveTextContent('Check that the server is running'));
    expect(startWorkspace).not.toHaveBeenCalled();
    await pick(user, 'Check connection');
    expect(await within(row()).findByText('Installed there: Codex.')).toBeVisible();
    expect(startWorkspace).toHaveBeenCalledWith('native');
    startWorkspace.mockRejectedValueOnce({ code: 'host-unreachable', message: 'The server could not be reached.' });
    await pick(user, 'Check connection');
    expect(await within(row()).findByText('The server could not be reached.')).toBeVisible();
  });
});

describe('a worker this Mac installed over SSH', () => {
  const outdated = { code: 'host-unreachable', message: 'The server could not be reached.' };

  function installed(version: string) {
    const record = { workerId: 'native', cloudWorkerId: worker.id, version };
    const calls: string[] = [];
    const personalWorkers = {
      list: async () => [record],
      install: vi.fn(async (id: string) => void calls.push(`install ${id}`)),
      startWorkspace: vi.fn(async (id: string) => {
        calls.push(`start ${id}`);
        return { gatewayPort: 41234 };
      }),
    };
    const host = new FakeHostBridge({ app: { getInfo: { version: '2.10.0', author: '', homedir: '' } } });
    setHostForTesting(Object.assign(host, { personalWorkers }) as never);
    const transport: CloudTransport = async () => data([worker]);
    render(<ProjectWorkers project={{ ...project, role: 'member' }} transport={transport} />);
    return { calls, personalWorkers };
  }
  afterEach(() => resetHostForTesting());

  it('is updated and restarted only after the person confirms, and can be tried again', async () => {
    const user = userEvent.setup();
    const { calls, personalWorkers } = installed('2.9.0');
    await user.click(await screen.findByRole('button', { name: 'Manage Build server' }));
    await user.click(screen.getByRole('menuitem', { name: 'Update worker…' }));
    const dialog = within(screen.getByRole('alertdialog', { name: 'Update worker?' }));
    expect(dialog.getByText(/Running work on this worker stops, for your teammates too/)).toBeVisible();
    expect(calls).toEqual([]);

    personalWorkers.install.mockRejectedValueOnce(outdated);
    await user.click(dialog.getByRole('button', { name: 'Update worker' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(outdated.message);
    expect(calls).toEqual([]);

    await user.click(dialog.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(calls).toEqual(['install native', 'start native']);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Manage Build server' }));
    expect(screen.queryByRole('menuitem', { name: 'Update worker…' })).toBeNull();
  });

  it.each(['2.10.0', '2.11.0'])('offers no update from release %s', async (version) => {
    installed(version);
    await userEvent.click(await screen.findByRole('button', { name: 'Manage Build server' }));
    expect(screen.getByRole('menuitem', { name: 'Check connection' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Update worker…' })).toBeNull();
  });
});
