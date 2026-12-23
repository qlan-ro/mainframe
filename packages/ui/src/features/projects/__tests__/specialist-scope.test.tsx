import { bot, directory, fake } from './home-harness';
import { createCloudApi, type CloudTransport, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { signOutOfCloud, useCloudAccount } from '@/features/cloud/account';
import { bindLocalProject, refreshCloud } from '@/features/cloud/workspace';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { NewBotDialog } from '../NewBotDialog';
import { resetBotDirectories, useBotDirectory } from '../bot-directory';

vi.mock('@/store/adapters', async (original) => ({
  ...(await original<typeof import('@/store/adapters')>()),
  useAdapters: () => [{ id: 'codex', name: 'Codex', installed: true }],
}));

function OtherProject() {
  const { data } = useBotDirectory('studio');
  return <div data-testid="studio">{data && (data.bots.map((b) => b.name).join(', ') || 'No bots')}</div>;
}

afterEach(() => {
  cleanup();
  signOutOfCloud();
  resetBotDirectories();
});

it('offers a specialist in an already open second project only when explicitly made personal', async () => {
  const close = vi.fn();
  fake.list.mockResolvedValue({ ...directory, bots: [] });
  fake.create.mockImplementation(async (_port, _id, input) => {
    const made = { ...bot, ...input, id: 'finch' };
    if (input.personal) fake.list.mockResolvedValue({ ...directory, bots: [{ ...made, id: 'studio-finch' }] });
    return made;
  });
  render(
    <DaemonPortProvider port={42231}>
      <OtherProject />
      <NewBotDialog id="p" close={close} />
    </DaemonPortProvider>,
  );
  await screen.findByText('No bots');
  fireEvent.change(screen.getByTestId('bot-name'), { target: { value: 'Finch' } });
  const scope = screen.getByRole('combobox', { name: 'Available in' });
  expect(scope).toHaveTextContent('This project');
  fireEvent.keyDown(scope, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'All my projects' }));
  fireEvent.click(screen.getByTestId('bot-create'));
  await waitFor(() => expect(screen.getByTestId('studio')).toHaveTextContent('Finch'));
  expect(close).toHaveBeenCalledOnce();
});

it('starts a separate shared review for an owner without sending or discarding private fields', async () => {
  const project: CloudProject = {
    id: 'northwind',
    name: 'Northwind',
    membershipId: 'owner',
    role: 'owner',
    coordinatorName: null,
    coordinatorRevision: 0,
  };
  const requests: string[] = [];
  const transport: CloudTransport = async ({ path, body }) => {
    requests.push(JSON.stringify({ path, body }));
    const data =
      path === '/v1/workspace' ? { projects: [project], projectRevisions: {}, issues: [], invitations: [] } : [];
    return { status: 200, body: { data } };
  };
  const account = {
    profile: { id: 'u1', name: 'James', email: 'james@example.com' },
    signal: new AbortController().signal,
    api: createCloudApi(transport),
    transport,
  };
  useCloudAccount.setState({ account });
  bindLocalProject(account, project, 'p');
  await act(() => refreshCloud());
  render(
    <DaemonPortProvider port={42231}>
      <NewBotDialog id="p" close={vi.fn()} />
    </DaemonPortProvider>,
  );
  fireEvent.change(screen.getByTestId('bot-name'), { target: { value: 'Quiet Finch' } });
  fireEvent.change(screen.getByTestId('bot-instructions'), { target: { value: 'Personal note' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create shared bot…' }));
  expect(await screen.findByTestId('shared-bot-create')).toBeVisible();
  expect(screen.queryByDisplayValue('Quiet Finch')).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('Personal note')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('shared-bot-create-cancel'));
  expect(await screen.findByTestId('bot-instructions')).toHaveValue('Personal note');
  expect(screen.getByTestId('bot-name')).toHaveValue('Quiet Finch');
  expect(requests.join(' ')).not.toMatch(/Quiet Finch|Personal note/);
});

it('dismisses the private draft when the active worker changes', () => {
  const first = getActiveDaemon();
  const close = vi.fn();
  render(
    <DaemonPortProvider port={42231}>
      <NewBotDialog id="p" close={close} />
    </DaemonPortProvider>,
  );
  try {
    fireEvent.change(screen.getByTestId('bot-instructions'), { target: { value: 'Local preferences' } });
    act(() =>
      setActiveDaemon({ ...first, id: 'other', kind: 'remote', baseUrl: 'https://studio.example', token: 'test' }),
    );
    expect(close).toHaveBeenCalledOnce();
  } finally {
    cleanup();
    setActiveDaemon(first);
  }
});
