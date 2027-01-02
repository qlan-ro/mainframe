import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { editArtifactDraft, getArtifactDraft, listArtifactDrafts } from '@/lib/api/artifacts';
import { artifactPreviews } from '@/lib/api/artifact-previews';
import { ConnectionStatusProvider, type ConnectionStatus } from '@/app/ConnectionStatusContext';
import { useLayoutStore } from '@/store/layout';
import { ArtifactTabContext } from '../tab-context';
import { ArtifactLibrary } from '../ArtifactLibrary';
import { makeDraft, makeSummary, PROJECT_ID } from './draft-fixtures';
import { pageSaves, previewWorker, saveOnClose } from './preview-fixtures';
import { storeDeletes } from '../../undo-delete/pending';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

vi.mock('@/lib/api/artifacts', () => ({
  getArtifactDraft: vi.fn(),
  listArtifactDrafts: vi.fn(),
  editArtifactDraft: vi.fn(),
  importArtifactDraft: vi.fn(),
  markArtifactPublished: vi.fn(),
}));
vi.mock('@/lib/api/artifact-previews', () => ({ artifactPreviews: vi.fn() }));

it('asks before going back over unsaved edits, then returns to the same search', async () => {
  const user = userEvent.setup();
  const draft = makeDraft({ entrypoint: 'brief.md' });
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft).mockResolvedValue(draft);
  render(<ArtifactLibrary projectId={PROJECT_ID} onClose={vi.fn()} onChanged={vi.fn()} />);

  await user.type(screen.getByTestId('artifact-library-search'), 'launch');
  await user.click(await screen.findByTestId('artifact-library-draft-draft-1'));
  await user.click(await screen.findByTestId('artifact-view-edit'));
  await user.type(screen.getByTestId('artifact-library-editor'), 'x');
  await user.click(screen.getByTestId('artifact-back'));
  await user.click(screen.getByTestId('artifact-library-dirty-stay'));
  expect(screen.getByTestId('artifact-library-editor')).toBeVisible();

  await user.click(screen.getByTestId('artifact-back'));
  await user.click(screen.getByTestId('artifact-library-dirty-discard'));
  expect(screen.queryByTestId('artifact-bar')).not.toBeInTheDocument();
  expect(screen.getByTestId('artifact-library-search')).toHaveValue('launch');
  expect(screen.getByTestId('artifact-library-draft-draft-1')).toHaveFocus();
});

it('runs a saved HTML page on request with nothing allowed, and starts the next revision over', async () => {
  const user = userEvent.setup();
  const draft = makeDraft();
  const worker = previewWorker();
  vi.mocked(artifactPreviews).mockReturnValue(worker.api);
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft).mockResolvedValue(draft);
  vi.mocked(editArtifactDraft).mockResolvedValue(makeDraft({ revision: 2 }));
  render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={vi.fn()} />);

  expect(await screen.findByTestId('artifact-library-html-iframe')).toHaveAttribute('sandbox', '');
  expect(worker.opened).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'Interactive' }));
  expect(await screen.findByTestId('html-preview-frame')).toHaveAttribute('sandbox', 'allow-scripts');
  const first = { kind: 'draft', id: draft.id, version: 1 } as const;
  expect(worker.opened).toEqual([{ target: first, path: 'index.html', bundled: false }]);
  for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();

  await user.click(screen.getByRole('checkbox', { name: 'Forms, dialogs and downloads' }));
  await waitFor(() =>
    expect(screen.getByTestId('html-preview-frame')).toHaveAttribute('sandbox', 'allow-scripts allow-downloads'),
  );
  expect(worker.permissionsOf(first)).toEqual({ network: false, savedData: false, actions: true });

  await user.click(screen.getByTestId('artifact-view-edit'));
  await user.type(screen.getByTestId('artifact-library-editor'), 'x');
  await user.click(screen.getByTestId('artifact-view-preview'));
  expect(screen.getByRole('button', { name: 'Interactive' })).toBeDisabled();
  expect(screen.queryByTestId('html-preview-frame')).not.toBeInTheDocument();
  await user.click(screen.getByTestId('artifact-library-save'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Interactive' })).toBeEnabled());
  expect(screen.queryByTestId('html-preview-frame')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Interactive' }));
  await screen.findByTestId('html-preview-frame');
  for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();
});

it('keeps only what the running page itself saves, and nothing once that is turned off', async () => {
  const user = userEvent.setup();
  const draft = makeDraft();
  const worker = previewWorker();
  vi.mocked(artifactPreviews).mockReturnValue(worker.api);
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft).mockResolvedValue(draft);
  render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: 'Interactive' }));
  await user.click(await screen.findByRole('checkbox', { name: 'Saved data' }));
  await waitFor(() => expect(worker.opened).toHaveLength(2));

  const frame = await screen.findByTestId('html-preview-frame');
  fireEvent(
    window,
    new MessageEvent('message', {
      source: window,
      data: { type: 'mainframe-preview-data', data: { from: 'elsewhere' } },
    }),
  );
  pageSaves(frame, { plan: 'team' });
  await waitFor(() => expect(worker.saved).toEqual([{ plan: 'team' }]));

  await user.click(screen.getByRole('checkbox', { name: 'Saved data' }));
  await waitFor(() => expect(worker.opened).toHaveLength(3));
  pageSaves(await screen.findByTestId('html-preview-frame'), { plan: 'starter' });
  expect(await screen.findByRole('alert')).toHaveTextContent('This version may not save data.');
  expect(worker.saved).toEqual([{ plan: 'team' }]);
});

async function openSavingPage(tab = false) {
  const draft = makeDraft();
  const worker = previewWorker();
  const target = { kind: 'draft', id: draft.id, version: 1 } as const;
  await worker.api.setPreviewPermissions(target, { network: false, actions: false, savedData: true });
  vi.mocked(artifactPreviews).mockReturnValue(worker.api);
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft).mockResolvedValue(draft);
  const artifact = tab ? { projectId: PROJECT_ID, draftId: draft.id } : null;
  if (artifact) {
    const tabs = [{ id: 'notes', kind: 'artifact' as const, title: 'Notes', artifact }];
    useLayoutStore.setState({ run: { panes: [{ id: 'pane', tabs, active: 'notes' }], dir: 'v', flex: [1] } });
  }
  const library = (state: ConnectionStatus['state']) => (
    <ConnectionStatusProvider value={{ state, daemonStatus: '' }}>
      <ArtifactTabContext value={artifact}>
        <ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={vi.fn()} />
      </ArtifactTabContext>
    </ConnectionStatusProvider>
  );
  const { rerender } = render(library('connected'));
  fireEvent.click(await screen.findByRole('button', { name: 'Interactive' }));
  const frame = await screen.findByTestId<HTMLIFrameElement>('html-preview-frame');
  return { frame, worker, connection: (state: ConnectionStatus['state']) => rerender(library(state)) };
}

it('retries failed keys with later changes and clears the save warning', async () => {
  const { frame, worker } = await openSavingPage();
  vi.spyOn(worker.api, 'savePreviewData').mockRejectedValueOnce(new Error('Offline'));
  pageSaves(frame, { first: 'one' });
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  pageSaves(frame, { second: 'two' });
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(worker.saved).toEqual([{ first: 'one', second: 'two' }]);
});

it('waits for the page to close and its last save before leaving', async () => {
  const { frame, worker } = await openSavingPage();
  let finish!: () => void;
  const last = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const save = worker.api.savePreviewData;
  worker.api.savePreviewData = async (...args) => {
    await last;
    await save(...args);
  };
  saveOnClose(frame, { last: 'notes' });
  fireEvent.click(screen.getByTestId('artifact-back'));
  expect(frame.isConnected).toBe(true);
  finish();
  await waitFor(() => expect(frame.isConnected).toBe(false));
  expect(worker.saved).toEqual([{ last: 'notes' }]);
});

it('retries a failed write on Back even if pagehide has nothing to add', async () => {
  const { frame, worker } = await openSavingPage();
  vi.spyOn(worker.api, 'savePreviewData').mockRejectedValueOnce(new Error('Offline'));
  pageSaves(frame, { plan: 'one' });
  await screen.findByRole('alert');
  saveOnClose(frame);
  fireEvent.click(screen.getByTestId('artifact-back'));
  await waitFor(() => expect(frame.isConnected).toBe(false));
  expect(worker.saved).toEqual([{ plan: 'one' }]);
});

it.each([
  'artifact-reload',
  'artifact-interactive',
  'artifact-view-edit',
  'artifact-permission-network',
  'artifact-file-brief.md',
])('flushes pagehide on %s', async (id) => {
  const { frame, worker } = await openSavingPage();
  saveOnClose(frame, { last: 'one' });
  if (id.startsWith('artifact-file-')) await userEvent.click(screen.getByTestId('artifact-file'));
  await userEvent.click(await screen.findByTestId(id));
  await waitFor(() => expect(frame.isConnected).toBe(false));
  expect(worker.saved).toEqual([{ last: 'one' }]);
});

it('keeps the failed final write when discard is cancelled and Back is tried again', async () => {
  const { frame, worker } = await openSavingPage();
  const fail = vi.spyOn(worker.api, 'savePreviewData').mockRejectedValue(new Error('Offline'));
  saveOnClose(frame, { last: 'one' });
  fireEvent.click(screen.getByTestId('artifact-back'));
  await userEvent.click(await screen.findByTestId('confirm-dialog-cancel'));
  fail.mockRestore();
  await userEvent.click(screen.getByTestId('artifact-back'));
  await waitFor(() => expect(frame.isConnected).toBe(false));
  expect(worker.saved).toEqual([{ last: 'one' }]);
});

it('offers a way out of a workspace tab with a stalled save and missing host acknowledgement', async () => {
  const { frame, worker } = await openSavingPage(true);
  worker.api.savePreviewData = () => new Promise(() => {});
  pageSaves(frame, { plan: 'one' });
  vi.useFakeTimers();
  try {
    await act(async () => {
      for (let i = 0; i < 2; i++) useLayoutStore.getState().closeRunTab('pane', 'notes');
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(useLayoutStore.getState().run?.panes[0]?.tabs).toHaveLength(1);
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'));
    await act(async () => {});
    expect(useLayoutStore.getState().run?.panes[0]?.tabs.some((t) => t.id === 'notes')).toBeFalsy();
  } finally {
    vi.useRealTimers();
    useLayoutStore.setState({ run: null });
  }
});

it('leaves a host that never started without a data loss prompt', async () => {
  const { frame } = await openSavingPage();
  fireEvent.click(screen.getByTestId('artifact-back'));
  await waitFor(() => expect(frame.isConnected).toBe(false));
});

it.each(['large first', 'small first', 'together'])('keeps smaller changes over quota, %s', async (order) => {
  const { frame, worker } = await openSavingPage();
  const save = worker.api.savePreviewData;
  worker.api.savePreviewData = (target, data) =>
    data.large ? Promise.reject(Object.assign(new Error('Too large'), { status: 400 })) : save(target, data);
  const small = { small: 'ok' };
  const large = { large: 'value'.repeat(100) };
  if (order === 'together') pageSaves(frame, { ...small, ...large });
  else {
    if (order === 'small first') vi.spyOn(worker.api, 'savePreviewData').mockRejectedValueOnce(new Error('Offline'));
    pageSaves(frame, order === 'small first' ? small : large);
    await screen.findByRole('alert');
    pageSaves(frame, order === 'small first' ? large : small);
  }
  await waitFor(() => expect(worker.saved).toContainEqual({ small: 'ok' }));
  expect(screen.getByRole('alert')).toBeVisible();
});

it('retries failed entries when the worker reconnects without restarting the page', async () => {
  const { frame, worker, connection } = await openSavingPage();
  connection('disconnected');
  vi.spyOn(worker.api, 'savePreviewData').mockRejectedValueOnce(new Error('Offline'));
  pageSaves(frame, { note: 'kept' });
  await screen.findByRole('alert');
  connection('connected');
  await waitFor(() => expect(worker.saved).toEqual([{ note: 'kept' }]));
  expect(screen.getByTestId('html-preview-frame')).toBe(frame);
});

it('discards a draft at once and goes back to a list without it', async () => {
  const user = userEvent.setup();
  const draft = makeDraft({ entrypoint: 'brief.md' });
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft).mockResolvedValue(draft);
  render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={vi.fn()} />);
  await screen.findByTestId('artifact-library-markdown-preview');
  const menu = within(screen.getByTestId('artifact-bar')).getByRole('button', { name: 'Actions for Launch brief' });
  await user.click(menu);
  await user.click(await screen.findByRole('menuitem', { name: 'Discard draft' }));
  await waitFor(() => expect(screen.queryByTestId('artifact-bar')).not.toBeInTheDocument());
  await waitFor(() => expect(listArtifactDrafts).toHaveBeenCalled());
  expect(screen.queryByTestId('artifact-library-draft-draft-1')).toBeNull();
  act(() => storeDeletes([]));
  expect(await screen.findByTestId('artifact-library-draft-draft-1')).toBeVisible();
});

it('reloads the selected file', async () => {
  const draft = makeDraft();
  vi.mocked(listArtifactDrafts).mockResolvedValue([makeSummary(draft)]);
  vi.mocked(getArtifactDraft)
    .mockResolvedValueOnce(draft)
    .mockResolvedValue({
      ...draft,
      revision: 2,
      files: [draft.files[0]!, { path: 'brief.md', contentBase64: btoa('New headline') }],
    });
  render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId={draft.id} onClose={vi.fn()} onChanged={vi.fn()} />);
  await userEvent.click(await screen.findByTestId('artifact-file'));
  await userEvent.click(await screen.findByTestId('artifact-file-brief.md'));
  await userEvent.click(screen.getByTestId('artifact-reload'));
  expect(await screen.findByText('New headline')).toBeVisible();
});
