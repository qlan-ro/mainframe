import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudMember, CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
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

async function choose(action: RegExp) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Manage access to Build server' }));
  await user.click(screen.getByRole('button', { name: action }));
  return user;
}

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
  expect(screen.queryByRole('button', { name: /Manage access|Add project worker|Retire worker/i })).toBeNull();
  expect(transport.mock.calls).toEqual([[{ path, method: 'GET' }]]);
});

it('revokes and grants a live membership on one worker, replaying an uncertain request unchanged', async () => {
  const transport = vi.fn<CloudTransport>().mockImplementation(async (req) => {
    if (req.method === 'GET') return data(req.path === path ? [worker, second] : [member]);
    const writes = transport.mock.calls.filter(([req]) => req.method === 'PUT').length;
    if (writes === 1) throw new Error('Connection interrupted');
    return data({ ...worker, revision: writes + 2, grantedMembershipIds: writes === 2 ? [] : ['rae-live'] });
  });
  render(<ProjectWorkers project={project} transport={transport} />);
  const user = await choose(/Revoke access for Rae/);
  const dialog = within(screen.getByRole('alertdialog'));
  expect(dialog.getByText(/Shared links they created/)).toBeVisible();
  await user.click(dialog.getByRole('button', { name: 'Revoke access' }));
  await user.click(await dialog.findByRole('button', { name: 'Retry' }));
  await user.click(await screen.findByRole('button', { name: 'Grant access for Rae' }));
  expect(screen.getByRole('alertdialog')).toHaveTextContent(/Whoever runs the server has to start it there before Rae/);
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Grant access' }));
  const writes = transport.mock.calls.flat().filter((req) => req.method === 'PUT');
  expect(writes[0]).toMatchObject({
    path: grantPath,
    body: { granted: false, revision: 3, requestId: expect.any(String) },
  });
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[2]).toMatchObject({ path: grantPath, body: { granted: true, revision: 4 } });
  await user.click(screen.getByRole('button', { name: 'Add project worker' }));
  expect(useSetupView.getState().view).toEqual({ kind: 'wizard', projectId: 'studio' });
});

it('requires a new review after a stale revision and removes a worker only after confirmed retirement', async () => {
  let current = worker;
  const transport = vi.fn<CloudTransport>().mockImplementation(async (req) => {
    if (req.method === 'GET') return data(req.path === path ? [current, second] : [member]);
    if (current.revision === 3) {
      current = { ...worker, revision: 4 };
      return error(409, 'stale_revision');
    }
    return data({ ...current, retiredAt: '2026-01-01', revision: 5 });
  });
  render(<ProjectWorkers project={project} transport={transport} />);
  const user = await choose(/Retire worker/);
  expect(screen.queryByRole('button', { name: 'Add project worker' })).toBeNull();
  const confirm = () => within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retire worker' });
  expect(screen.getByText(/Published project material stays available/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(transport.mock.calls.every(([req]) => req.method === 'GET')).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Retire worker…' }));
  await user.click(confirm());
  expect(await screen.findByRole('alert')).toHaveTextContent(/Refresh and review/);
  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText(worker.name)).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Manage access to Build server/ }));
  await user.click(screen.getByRole('button', { name: 'Retire worker…' }));
  await user.click(confirm());
  expect(screen.queryByText(worker.name)).toBeNull();
  expect(screen.getByText(second.name)).toBeVisible();
  const writes = transport.mock.calls.flat().filter((req) => req.method === 'POST');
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
  const user = await choose(/Revoke access for Rae/);
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revoke access' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/no longer have permission/);
  expect(screen.queryByRole('button', { name: 'Add project worker' })).toBeNull();
  transport.mockResolvedValue(error(404, 'project_not_found'));
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/no longer have access/);
});

it('checks only the current member’s workspace and releases the ticket even when the worker goes offline', async () => {
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example');
  let held = false;
  const transport: CloudTransport = async (req) => {
    if (req.path === path) return data([worker, { ...second, workspaceId: null }]);
    if (req.path === path + '/build/access') {
      held = true;
      return data({
        workspaceId: worker.workspaceId,
        ticket: 'temporary',
        expiresAt: new Date(Date.now() + 300000).toISOString(),
      });
    }
    if (req.path === path + '/build/access/release') {
      held = false;
      return data(null);
    }
    return error(403, 'denied');
  };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        data: [
          { name: 'Codex', installed: true },
          { name: 'Claude Code', installed: false },
        ],
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', fetcher);
  try {
    render(<ProjectWorkers project={{ ...project, role: 'member' }} transport={transport} />);
    const user = userEvent.setup();
    const check = await screen.findByRole('button', { name: 'Check setup on Build server' });
    expect(screen.queryByRole('button', { name: 'Check setup on Test server' })).toBeNull();
    await user.click(check);
    expect(await screen.findByText('Installed on your workspace · Codex')).toBeVisible();
    expect(held).toBe(false);
    expect(fetcher).toHaveBeenCalledWith(
      'https://707269766174652d776f726b7370616365.workers.example/api/adapters',
      expect.objectContaining({
        headers: { Authorization: 'Bearer temporary' },
        redirect: 'error',
        credentials: 'omit',
      }),
    );
    await user.click(check);
    expect(await screen.findByText('Couldn’t reach this worker. Check its setup and try again.')).toBeVisible();
    expect(screen.queryByText(/Installed on your workspace/)).toBeNull();
    expect(held).toBe(false);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it('starts a worker this Mac installed again before checking it, and says why when it can’t', async () => {
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example');
  let running = false;
  const startWorkspace = vi.fn(async (): Promise<{ gatewayPort: number }> => {
    running = true;
    return { gatewayPort: 41234 };
  });
  const list = async () => [{ workerId: 'native', cloudWorkerId: worker.id }];
  setHostForTesting(Object.assign(new FakeHostBridge(), { personalWorkers: { list, startWorkspace } }) as never);
  vi.stubGlobal('fetch', async () =>
    running ? Response.json({ data: [{ name: 'Codex', installed: true }] }) : new Response(null, { status: 502 }),
  );
  const expiresAt = new Date(Date.now() + 300000).toISOString();
  const transport: CloudTransport = async (req) =>
    data(req.path === path ? [worker] : { workspaceId: worker.workspaceId, ticket: 'temporary', expiresAt });
  try {
    render(<ProjectWorkers project={{ ...project, role: 'member' }} transport={transport} />);
    const check = await screen.findByRole('button', { name: 'Check setup on Build server' });
    await userEvent.click(check);
    expect(await screen.findByText('Installed on your workspace · Codex')).toBeVisible();
    expect(startWorkspace).toHaveBeenCalledWith('native');
    startWorkspace.mockRejectedValueOnce({ code: 'host-unreachable', message: 'The server could not be reached.' });
    await userEvent.click(check);
    expect(await screen.findByText('The server could not be reached.')).toBeVisible();
  } finally {
    resetHostForTesting();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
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
    await user.click(await screen.findByRole('button', { name: 'Actions for Build server' }));
    await user.click(screen.getByRole('menuitem', { name: 'Update worker…' }));
    const dialog = within(screen.getByRole('alertdialog', { name: 'Update Build server?' }));
    expect(dialog.getByText(/Running work on this worker stops, for your teammates too/)).toBeVisible();
    expect(calls).toEqual([]);

    personalWorkers.install.mockRejectedValueOnce(outdated);
    await user.click(dialog.getByRole('button', { name: 'Update worker' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(outdated.message);
    expect(calls).toEqual([]);

    await user.click(dialog.getByRole('button', { name: 'Update worker' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(calls).toEqual(['install native', 'start native']);
    expect(screen.queryByRole('button', { name: 'Actions for Build server' })).toBeNull();
  });

  it.each(['2.10.0', '2.11.0'])('offers no update from release %s', async (version) => {
    installed(version);
    await screen.findByText(worker.name);
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Actions for Build server' })).toBeNull();
  });
});
