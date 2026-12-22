import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { createCloudApi, type CloudProject, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { signOutOfCloud, useCloudAccount } from '../../cloud/account';
import { refreshCloud } from '../../cloud/workspace';
import { AddWorkerDialog, useOwnedProjects } from '../AddWorkerDialog';

afterEach(() => {
  cleanup();
  signOutOfCloud();
});

const STUDIO: CloudProject = {
  id: 'studio',
  name: 'Studio',
  membershipId: 'm-studio',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};
const LAB: CloudProject = {
  id: 'lab',
  name: 'Lab',
  membershipId: 'm-lab',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};
const GUEST: CloudProject = {
  id: 'guest',
  name: 'Guest',
  membershipId: 'm-guest',
  role: 'member',
  coordinatorName: null,
  coordinatorRevision: 0,
};

function cloud(initial: CloudProject[]) {
  let projects: CloudProject[] | undefined = initial;
  const transport = vi.fn<CloudTransport>(async ({ path, body }) => {
    if (path === '/v1/workspace')
      return projects
        ? { status: 200, body: { data: { projects, invitations: [], issues: [] } } }
        : { status: 503, body: { code: 'unavailable', error: 'down' } };
    return { status: 201, body: { data: { id: 'w1', ...(body as object) } } };
  });
  const controller = new AbortController();
  useCloudAccount.setState({
    account: {
      profile: { id: 'u1', email: 'owner@example.com', name: 'Owner' },
      api: createCloudApi(transport),
      signal: controller.signal,
      transport,
    },
  });
  const sync = async (next: CloudProject[] | undefined) => {
    projects = next;
    await act(() => refreshCloud());
  };
  return { transport, sync };
}

async function setup(projects: CloudProject[]) {
  const server = cloud(projects);
  await server.sync(projects);
  const close = vi.fn();
  const personal = vi.fn();
  render(<AddWorkerDialog close={close} onPersonal={personal} />);
  return { ...server, close, personal, user: userEvent.setup() };
}

async function registerFor(user: ReturnType<typeof userEvent.setup>, project: string) {
  await user.click(screen.getByRole('radio', { name: /Project worker/ }));
  await user.click(screen.getByRole('radio', { name: new RegExp(project) }));
  await user.click(screen.getByRole('button', { name: 'Continue' }));
}

it.each([
  ['signed out', undefined, false],
  ['a member of someone else’s project', [GUEST], false],
  ['the owner of a project', [GUEST, STUDIO], true],
])('Add worker asks who can use it only for %s', async (_name, projects, asks) => {
  if (projects) await cloud(projects).sync(projects);
  const { result } = renderHook(() => useOwnedProjects());
  expect(result.current?.projects.map((p) => p.id)).toEqual(asks ? ['studio'] : undefined);
});

it('registers a project worker in the chosen owned project with its live Cloud connection', async () => {
  const { transport, user, close, personal } = await setup([STUDIO, LAB, GUEST]);
  expect(screen.queryByRole('radio', { name: /Guest/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await registerFor(user, 'Lab');

  expect(screen.getByRole('dialog', { name: 'Add worker to Lab' })).toHaveTextContent(/doesn’t install anything/);
  await user.type(screen.getByLabelText('Worker name'), 'Build server');
  await user.type(screen.getByLabelText('Public worker ID'), 'build-public');
  await user.click(screen.getByRole('button', { name: 'Register worker' }));

  expect(transport).toHaveBeenLastCalledWith(
    expect.objectContaining({ method: 'POST', path: '/v1/projects/lab/workers' }),
  );
  expect(close).toHaveBeenCalledOnce();
  expect(personal).not.toHaveBeenCalled();
});

it('hands a personal worker to the existing setup by keyboard, without Cloud calls', async () => {
  const { transport, user, personal } = await setup([STUDIO]);
  const calls = transport.mock.calls.length;
  screen.getByRole('radio', { name: /Personal worker/ }).focus();
  await user.keyboard(' ');
  await user.tab();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(personal).toHaveBeenCalledOnce();
  expect(transport.mock.calls.length).toBe(calls);
});

it.each([
  ['the role changes', [{ ...STUDIO, role: 'member' as const }], false],
  ['the membership is replaced', [{ ...STUDIO, membershipId: 'm-new' }], true],
  ['the project is gone', [], false],
  ['membership can’t be confirmed', undefined, false],
])('stops a registration when %s and does not resume it', async (_name, next, canChooseAgain) => {
  const { sync, user } = await setup([STUDIO]);
  await registerFor(user, 'Studio');
  expect(screen.getByLabelText('Public worker ID')).toBeInTheDocument();

  await sync(next);
  expect(screen.queryByLabelText('Public worker ID')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent(/access to that project changed/);
  expect(screen.getByRole('radio', { name: /Project worker/ }).hasAttribute('disabled')).toBe(!canChooseAgain);

  await sync([STUDIO]);
  expect(screen.queryByLabelText('Public worker ID')).toBeNull();
});

it('closes when the member signs out mid-registration', async () => {
  const { user, close } = await setup([STUDIO]);
  await registerFor(user, 'Studio');
  act(() => signOutOfCloud());
  expect(screen.queryByLabelText('Public worker ID')).toBeNull();
  expect(close).toHaveBeenCalled();
});
