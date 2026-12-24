import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { confirmWorkerBinding } from '@/features/sessions/run-on/worker-bindings';
import { encodeTextToBase64 } from '../draft-files';
import { previewWorker } from './preview-fixtures';

const local = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), edit: vi.fn(), create: vi.fn() }));
vi.mock('@/lib/api/artifacts', () => ({
  listArtifactDrafts: local.list,
  getArtifactDraft: local.get,
  editArtifactDraft: local.edit,
  createArtifactDraft: local.create,
  importArtifactDraft: vi.fn(),
  markArtifactPublished: vi.fn(),
}));

const registry = vi.hoisted(() => ({ remotes: [] as DaemonMeta[], loaded: true }));
vi.mock('@/features/daemon/use-daemon-registry', async (original) => ({
  ...(await original<object>()),
  useRemoteDaemons: () => registry.remotes,
  peekRemoteDaemons: () => registry.remotes,
  remoteDaemonsLoaded: () => registry.loaded,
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
import { useDrafts } from '../use-drafts';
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
      markPublished: vi.fn(),
      undo: reachable(() => ({ ...remoteDraft, revision: 3 })),
      previews: vi.fn(() => previewWorker().api),
    },
    chat: reachable(() => ({ title: 'Server chat' })),
  };
}

function renderLibrary() {
  return render(<ArtifactLibrary projectId={MAC_PROJECT} onClose={vi.fn()} onChanged={vi.fn()} />);
}

async function editTo(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(await screen.findByTestId('artifact-view-edit'));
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
    registry.loaded = true;
    registry.remotes = [{ id: SERVER, label: 'Studio Server', host: 'studio', kind: 'remote' } as DaemonMeta];
    local.list.mockResolvedValue([{ ...remoteDraft, id: 'local-1', projectId: MAC_PROJECT, title: 'Mac notes' }]);
    confirmWorkerBinding({ originWorkerId: SERVER, originProjectId: 'srv-proj', workerId: 'local' }, MAC_PROJECT);
  });
  afterEach(() => vi.clearAllMocks());

  it('lists every worker’s drafts together and saves a server draft only on the server', async () => {
    const user = userEvent.setup();
    renderLibrary();

    expect(await screen.findByTestId('artifact-library-draft-local-1')).toHaveTextContent('Mac notes');
    await user.click(await screen.findByTestId('artifact-library-draft-remote-1'));
    expect(screen.queryByTestId('artifact-library-draft-remote-cloud')).not.toBeInTheDocument();
    expect(screen.queryByText(/Studio Server/)).not.toBeInTheDocument();

    await editTo(user, 'Edited from the Mac');
    await user.click(screen.getByTestId('artifact-library-save'));

    await waitFor(() => expect(screen.getByTestId('artifact-library-save')).toHaveTextContent('Saved'));
    expect(api.drafts.edit).toHaveBeenCalledWith('srv-proj', 'remote-1', {
      expectedRevision: 1,
      files: [{ path: 'notes.md', contentBase64: encodeTextToBase64('Edited from the Mac') }],
    });
    expect(api.projects.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(local.edit).not.toHaveBeenCalled();
    expect(local.create).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Remote brief|Edited from the Mac/);
  });

  it('says that drafts may be missing until every worker answered, and lists the others meanwhile', async () => {
    let answer!: (drafts: ArtifactDraft[]) => void;
    api.drafts.list.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result } = renderHook(() => useDrafts(MAC_PROJECT));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.drafts.map((entry) => entry.draft.id)).toEqual(['local-1']);
    expect(result.current.finding).toBe(true);
    await waitFor(() => expect(api.drafts.list).toHaveBeenCalled());
    answer([remoteDraft]);
    await waitFor(() => expect(result.current.finding).toBe(false));
    expect(result.current.drafts).toHaveLength(2);
  });

  it('refuses to open a draft once the linked project is gone from the server', async () => {
    const user = userEvent.setup();
    renderLibrary();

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
    renderLibrary();

    await user.click(await screen.findByTestId('artifact-library-draft-remote-1'));
    await editTo(user, 'Kept while offline');
    server.online = false;
    await user.click(screen.getByTestId('artifact-library-save'));

    const notice = await screen.findByTestId('worker-library-unavailable');
    expect(notice).toHaveTextContent('Studio Server is offline or unreachable.');
    expect(within(notice).getByTestId('worker-library-kept')).toHaveTextContent('Server notes');
    expect(screen.queryByTestId('artifact-library-editor')).not.toBeInTheDocument();
    expect(screen.queryByText(/Remote brief/)).not.toBeInTheDocument();

    await user.click(screen.getByTestId('artifact-close'));
    expect(screen.getByTestId('artifact-library-dirty-guard')).toBeInTheDocument();
    await user.click(screen.getByTestId('artifact-library-dirty-stay'));

    server.online = true;
    await user.click(screen.getByTestId('worker-library-retry'));
    await user.click(await screen.findByTestId('artifact-view-edit'));
    expect(screen.getByTestId('artifact-library-editor')).toHaveValue('Kept while offline');
    await user.click(screen.getByTestId('artifact-library-save'));

    await waitFor(() => expect(api.drafts.edit).toHaveBeenCalledTimes(1));
    expect(api.drafts.edit).toHaveBeenCalledWith('srv-proj', 'remote-1', {
      expectedRevision: 1,
      files: [{ path: 'notes.md', contentBase64: encodeTextToBase64('Kept while offline') }],
    });
  });

  it('runs a server draft and undoes its agent’s change on the server', async () => {
    const user = userEvent.setup();
    const { api: previews, opened } = previewWorker();
    api.drafts.previews.mockReturnValue(previews);
    const agentChange = { chatId: 'c1', previousRevision: 1, changedAt: remoteDraft.updatedAt, editedSince: false };
    const page = { path: 'notes.html', contentBase64: encodeTextToBase64('<button>Go</button>') };
    api.drafts.get.mockResolvedValue({
      ...remoteDraft,
      revision: 2,
      entrypoint: page.path,
      files: [page],
      agentChange,
    });
    renderLibrary();
    await user.click(await screen.findByTestId('artifact-library-draft-remote-1'));
    expect(await screen.findByText(/The agent in “Server chat” changed this draft/)).toBeVisible();

    await user.click(screen.getByTestId('artifact-interactive'));
    await screen.findByTestId('html-preview-frame');
    expect(api.drafts.previews).toHaveBeenCalledWith('srv-proj');
    expect(opened.map((o) => o.target)).toEqual([{ kind: 'draft', id: 'remote-1', version: 2 }]);

    await user.click(screen.getByTestId('artifact-agent-undo'));
    await waitFor(() => expect(screen.queryByTestId('artifact-agent-change')).not.toBeInTheDocument());
    expect(api.drafts.undo).toHaveBeenCalledWith('srv-proj', 'remote-1', { expectedRevision: 2 });
  });

  it('keeps an offline worker’s draft in the list by name, before its worker is known and after', async () => {
    const user = userEvent.setup();
    const first = renderLibrary();
    await screen.findByTestId('artifact-library-draft-remote-1');
    first.unmount();

    server.online = false;
    const paired = registry.remotes;
    Object.assign(registry, { remotes: [], loaded: false });
    const starting = renderLibrary();
    await screen.findByTestId('artifact-library-draft-local-1');
    starting.unmount();
    Object.assign(registry, { remotes: paired, loaded: true });
    renderLibrary();

    const row = await screen.findByTestId('artifact-library-draft-remote-1');
    expect(row).toHaveTextContent('Server notes');
    expect(await screen.findByText(/Studio Server is offline/)).toBeVisible();
    await user.click(row);
    expect(await screen.findByTestId('worker-library-unavailable')).toBeVisible();
    expect(screen.getByTestId('artifact-title')).toHaveTextContent('Server notes');
  });

  it('forgets a draft’s name once its worker is unpaired', async () => {
    const first = renderLibrary();
    await screen.findByTestId('artifact-library-draft-remote-1');
    first.unmount();
    registry.remotes = [];
    renderLibrary();
    await screen.findByTestId('artifact-library-draft-local-1');
    expect(screen.queryByTestId('artifact-library-draft-remote-1')).not.toBeInTheDocument();
    expect(JSON.stringify({ ...localStorage })).not.toContain('Server notes');
  });

  it('reads no other worker without a confirmed Run on binding', async () => {
    localStorage.clear();
    renderLibrary();
    await screen.findByTestId('artifact-library-draft-local-1');
    expect(api.drafts.list).not.toHaveBeenCalled();
  });
});
