import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { confirmWorkerBinding } from '@/features/sessions/run-on/worker-bindings';
import { encodeTextToBase64 } from '../draft-files';

const local = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), edit: vi.fn(), create: vi.fn() }));
vi.mock('@/lib/api/artifacts', () => ({
  listArtifactDrafts: local.list,
  getArtifactDraft: local.get,
  editArtifactDraft: local.edit,
  createArtifactDraft: local.create,
}));

const registry = vi.hoisted(() => ({ remotes: [] as DaemonMeta[] }));
vi.mock('@/features/daemon/use-daemon-registry', async (original) => ({
  ...(await original<object>()),
  useRemoteDaemons: () => registry.remotes,
  peekRemoteDaemons: () => registry.remotes,
}));

type Api = Awaited<ReturnType<typeof import('@/features/projects/placement/worker-client').workerApi>>;
const server = vi.hoisted(() => ({ online: true, projects: ['srv-proj'], api: null as Api | null }));
vi.mock('@/features/projects/placement/worker-client', async (original) => {
  const actual = await original<typeof import('@/features/projects/placement/worker-client')>();
  return {
    ...actual,
    useActiveWorkerId: () => 'local',
    workerLabel: (id: string) =>
      id === 'local' ? 'This Mac' : id === 'ssh:studio' ? 'Studio Server' : 'Unpaired worker',
    workerApi: async (id: string) => {
      if (id !== 'ssh:studio' || !server.api) throw new actual.WorkerUnavailable('That worker is no longer paired.');
      return server.api;
    },
  };
});

import { ArtifactLibrary } from '../ArtifactLibrary';
import { WorkerUnavailable } from '@/features/projects/placement/worker-client';

const SERVER = 'ssh:studio';
const MAC_PROJECT = 'proj-mac';
const BODY = '# Remote brief\nWritten on the server';

const remoteDraft: ArtifactDraft = {
  id: 'remote-1',
  projectId: 'srv-proj',
  title: 'Server notes',
  entrypoint: 'notes.md',
  revision: 1,
  createdAt: '2026-12-19T01:00:00Z',
  updatedAt: '2026-12-19T01:05:00Z',
  files: [{ path: 'notes.md', contentBase64: encodeTextToBase64(BODY) }],
};
const imported = { ...remoteDraft, id: 'remote-cloud', title: 'Imported copy', base: {} as ArtifactDraft['base'] };

function reachable<T>(value: () => T) {
  return vi.fn(async () => {
    if (!server.online) throw new WorkerUnavailable('Studio Server is offline or unreachable.');
    return value();
  });
}

function fakeServer() {
  return {
    label: 'Studio Server',
    projects: reachable(() => server.projects.map((id) => ({ id, available: true }))),
    drafts: {
      list: reachable(() => [remoteDraft, imported]),
      get: reachable(() => remoteDraft),
      edit: reachable(() => ({ ...remoteDraft, revision: 2 })),
    },
  };
}

function renderLibrary(initialWorker?: string) {
  return render(
    <ArtifactLibrary projectId={MAC_PROJECT} initialWorker={initialWorker} onClose={vi.fn()} onChanged={vi.fn()} />,
  );
}

async function editTo(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(await screen.findByTestId('artifact-library-tab-edit'));
  const editor = screen.getByTestId('artifact-library-editor');
  await user.clear(editor);
  await user.type(editor, text);
}

describe('private drafts on a linked personal worker', () => {
  let api: ReturnType<typeof fakeServer>;
  beforeEach(() => {
    localStorage.clear();
    Object.assign(server, { online: true, projects: ['srv-proj'] });
    api = fakeServer();
    server.api = api as unknown as Api;
    registry.remotes = [{ id: SERVER, label: 'Studio Server', host: 'studio', kind: 'remote' } as DaemonMeta];
    local.list.mockResolvedValue([]);
    confirmWorkerBinding({ originWorkerId: SERVER, originProjectId: 'srv-proj', workerId: 'local' }, MAC_PROJECT);
  });
  afterEach(() => vi.clearAllMocks());

  it('opens and edits a server draft from This Mac, saving only on the server', async () => {
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await screen.findByRole('combobox', { name: 'Show private drafts on' }));
    await user.click(await screen.findByRole('option', { name: 'Studio Server' }));
    await user.click(await screen.findByTestId('artifact-library-draft-remote-1'));
    expect(screen.queryByTestId('artifact-library-draft-remote-cloud')).not.toBeInTheDocument();
    expect(screen.queryByTestId('artifact-library-open-capture')).not.toBeInTheDocument();
    expect(screen.getByTestId('worker-library-origin')).toHaveTextContent('Opened from Studio Server');

    await editTo(user, 'Edited from the Mac');
    await user.click(screen.getByTestId('artifact-library-save'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-draft-revision')).toHaveTextContent('rev 2'));
    expect(api.drafts.edit).toHaveBeenCalledWith('srv-proj', 'remote-1', {
      expectedRevision: 1,
      files: [{ path: 'notes.md', contentBase64: encodeTextToBase64('Edited from the Mac') }],
    });
    expect(api.projects.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(local.edit).not.toHaveBeenCalled();
    expect(local.create).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Remote brief|Edited from the Mac/);
  });

  it('refuses to open a draft once the linked project is gone from the server', async () => {
    const user = userEvent.setup();
    renderLibrary(SERVER);

    const row = await screen.findByTestId('artifact-library-draft-remote-1');
    server.projects = [];
    await user.click(row);

    const notice = await screen.findByTestId('worker-library-unavailable');
    expect(notice).toHaveTextContent('The linked project is no longer on Studio Server.');
    expect(api.drafts.get).not.toHaveBeenCalled();
    expect(screen.queryByText(/Remote brief/)).not.toBeInTheDocument();
  });

  it('keeps unsaved edits in memory while the server is offline and saves them there on reconnect', async () => {
    const user = userEvent.setup();
    renderLibrary(SERVER);

    await user.click(await screen.findByTestId('artifact-library-draft-remote-1'));
    await editTo(user, 'Kept while offline');
    server.online = false;
    await user.click(screen.getByTestId('artifact-library-save'));

    const notice = await screen.findByTestId('worker-library-unavailable');
    expect(notice).toHaveTextContent('Can’t reach drafts on Studio Server');
    expect(within(notice).getByTestId('worker-library-kept')).toHaveTextContent('Server notes');
    expect(screen.queryByTestId('artifact-library-editor')).not.toBeInTheDocument();
    expect(screen.queryByText(/Remote brief/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('artifact-library-draft-title')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('artifact-library-close'));
    expect(screen.getByTestId('artifact-library-dirty-guard')).toBeInTheDocument();
    await user.click(screen.getByTestId('artifact-library-dirty-stay'));

    server.online = true;
    await user.click(screen.getByTestId('worker-library-retry'));
    await user.click(await screen.findByTestId('artifact-library-tab-edit'));
    expect(screen.getByTestId('artifact-library-editor')).toHaveValue('Kept while offline');
    await user.click(screen.getByTestId('artifact-library-save'));

    await waitFor(() => expect(api.drafts.edit).toHaveBeenCalledTimes(1));
    expect(api.drafts.edit).toHaveBeenCalledWith('srv-proj', 'remote-1', {
      expectedRevision: 1,
      files: [{ path: 'notes.md', contentBase64: encodeTextToBase64('Kept while offline') }],
    });
  });

  it('offers no worker choice without a confirmed Run on binding', async () => {
    localStorage.clear();
    renderLibrary();
    await screen.findByTestId('artifact-library-list-empty');
    expect(screen.queryByRole('combobox', { name: 'Show private drafts on' })).not.toBeInTheDocument();
  });
});
