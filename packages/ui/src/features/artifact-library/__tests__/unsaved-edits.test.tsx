/** Text typed into a draft survives whatever happens to its page until it is saved or discarded. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { useLayoutStore } from '@/store/layout';
import { WorkspaceTabPill } from '@/layout/WorkspaceTabPill';
import ArtifactTab from '../ArtifactTab';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { ApiRequestError } from '@/lib/api/http';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { encodeTextToBase64 } from '../draft-files';
import { makeDraft, makeSummary, PROJECT_ID } from './draft-fixtures';

const worker = vi.hoisted(() => ({ draft: null as unknown, hold: undefined as Promise<void> | undefined }));
const stored = () => worker.draft as ArtifactDraft;
const edit = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/artifacts', () => ({
  listArtifactDrafts: vi.fn(async () => [makeSummary(stored())]),
  getArtifactDraft: vi.fn(async () => stored()),
  editArtifactDraft: edit,
}));

vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ projectId: 'project' }) }));

import { ArtifactLibrary } from '../ArtifactLibrary';

const HERE = getActiveDaemon();
const withText = (revision: number, text: string) =>
  makeDraft({
    revision,
    entrypoint: 'brief.md',
    files: [{ path: 'brief.md', contentBase64: encodeTextToBase64(text) }],
  });
const field = () => screen.getByTestId<HTMLTextAreaElement>('artifact-library-editor');
const save = () => screen.getByTestId('artifact-library-save');
const show = () =>
  render(<ArtifactLibrary projectId={PROJECT_ID} initialDraftId="draft-1" onClose={vi.fn()} onChanged={vi.fn()} />);
const openEditor = async () => {
  const view = show();
  await userEvent.click(await screen.findByTestId('artifact-view-edit'));
  return view;
};
/** The worker's next save waits for the returned function. */
function holdSave(): () => void {
  let release!: () => void;
  worker.hold = new Promise((resolve) => (release = resolve));
  return release;
}

beforeEach(() => {
  worker.draft = withText(1, 'one');
  worker.hold = undefined;
  edit.mockReset().mockImplementation(async (_project, _id, { expectedRevision, files }) => {
    await worker.hold;
    if (expectedRevision !== stored().revision) throw new ApiRequestError('stale', [], 409, 'stale_draft_revision');
    worker.draft = { ...stored(), revision: expectedRevision + 1, files };
    return worker.draft;
  });
});
afterEach(() => {
  setActiveDaemon(HERE);
  forgetWorkers(() => true);
});

it.each([
  ['Save', 'artifact-library-save', 1],
  ['Save over latest', 'artifact-library-stale-save-anyway', 3],
])('%s keeps what is typed while it runs, as the next change', async (_name, button, revision) => {
  await openEditor();
  await userEvent.type(field(), ' two');
  if (revision > 1) {
    worker.draft = withText(revision, 'from the agent');
    await userEvent.click(save());
    await screen.findByTestId(button);
  }
  const release = holdSave();
  await userEvent.click(screen.getByTestId(button));
  await userEvent.type(field(), ' three');
  release();
  await waitFor(() => expect(save()).toBeEnabled());
  expect(field()).toHaveValue('one two three');

  await userEvent.click(save());
  await waitFor(() => expect(save()).toHaveTextContent('Saved'));
  expect(edit).toHaveBeenLastCalledWith(PROJECT_ID, 'draft-1', {
    expectedRevision: revision + 1,
    files: [{ path: 'brief.md', contentBase64: encodeTextToBase64('one two three') }],
  });
});

it('keeps going back to the old text as a change to the save that is running', async () => {
  await openEditor();
  await userEvent.type(field(), '!');
  const release = holdSave();
  await userEvent.click(save());
  await userEvent.type(field(), '{Backspace}');
  release();
  await waitFor(() => expect(save()).toBeEnabled());
  expect(field()).toHaveValue('one');
});

it('brings unsaved edits back on their own worker after a switch, and asks before they go', async () => {
  const first = await openEditor();
  await userEvent.type(field(), ' and more');
  setActiveDaemon({ ...HERE, id: 'den' });
  first.unmount();
  const there = await openEditor();
  expect(field()).toHaveValue('one');
  there.unmount();

  setActiveDaemon(HERE);
  const back = show();
  await waitFor(() => expect(field()).toHaveValue('one and more'));
  await userEvent.click(screen.getByTestId('artifact-back'));
  await userEvent.click(screen.getByTestId('artifact-library-dirty-discard'));
  back.unmount();
  await openEditor();
  expect(field()).toHaveValue('one');
});

it('forgets only what a save took when it ends after the page is gone', async () => {
  const first = await openEditor();
  await userEvent.type(field(), ' two');
  const release = holdSave();
  await userEvent.click(save());
  await userEvent.type(field(), ' three');
  first.unmount();
  release();
  await waitFor(() => expect(stored().revision).toBe(2));
  show();
  await waitFor(() => expect(field()).toHaveValue('one two three'));
  await userEvent.click(save());
  await waitFor(() => expect(save()).toHaveTextContent('Saved'));
  expect(edit.mock.lastCall![2]).toMatchObject({ expectedRevision: 2 });
});

it('keeps what was typed on a reopened page when the save of the closed one ends', async () => {
  const first = await openEditor();
  await userEvent.type(field(), ' two');
  const release = holdSave();
  await userEvent.click(save());
  first.unmount();
  const second = show();
  await waitFor(() => expect(field()).toHaveValue('one two'));
  await userEvent.type(field(), ' three');
  release();
  await waitFor(() => expect(stored().revision).toBe(2));
  second.unmount();
  show();
  await waitFor(() => expect(field()).toHaveValue('one two three'));
});

it('asks before closing a draft tab and drops only the edits the person discards', async () => {
  const target = { projectId: PROJECT_ID, draftId: 'draft-1' };
  const tab = { kind: 'artifact' as const, id: 'brief', title: 'Brief', artifact: target };
  const pane = { id: 'review', tabs: [tab], active: tab.id };
  useLayoutStore.setState({ run: { panes: [pane], dir: 'v', flex: [1] } });
  const view = render(
    <>
      <WorkspaceTabPill tab={tab} pane={pane} configs={[]} scopeStatuses={{}} onStop={() => undefined} />
      <ArtifactTab target={target} tabId={tab.id} visible />
      <ConfirmDialogHost />
    </>,
  );
  await userEvent.click(await screen.findByTestId('artifact-view-edit'));
  await userEvent.type(field(), ' two');
  const close = screen.getByTestId('workspace-tab-close-brief');
  await userEvent.click(close);
  await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
  expect(field()).toHaveValue('one two');
  await userEvent.click(close);
  await userEvent.click(await screen.findByTestId('confirm-dialog-confirm'));
  await waitFor(() => expect(useLayoutStore.getState().run).toBeNull());
  view.unmount();
  await openEditor();
  expect(field()).toHaveValue('one');
});

it('Close others asks once about unsaved edits, and closes every other tab or none', async () => {
  const target = { projectId: PROJECT_ID, draftId: 'draft-1' };
  const code = (id: string) => ({ kind: 'code' as const, id, title: id, path: id });
  const kept = code('kept.ts');
  const brief = { kind: 'artifact' as const, id: 'brief', title: 'Brief', artifact: target };
  const pane = { id: 'review', tabs: [kept, brief, code('other.ts')], active: brief.id };
  useLayoutStore.setState({ run: { panes: [pane], dir: 'v', flex: [1] } });
  const tabs = () => useLayoutStore.getState().run!.panes[0]!.tabs.map((tab) => tab.id);
  render(
    <>
      <WorkspaceTabPill tab={kept} pane={pane} configs={[]} scopeStatuses={{}} onStop={() => undefined} />
      <ArtifactTab target={target} tabId={brief.id} visible />
      <ConfirmDialogHost />
    </>,
  );
  await userEvent.click(await screen.findByTestId('artifact-view-edit'));
  await userEvent.type(field(), ' two');
  const closeOthers = async (answer: string) => {
    fireEvent.contextMenu(screen.getByTestId('workspace-tab-kept.ts'));
    await userEvent.click(await screen.findByTestId('workspace-close-others'));
    await userEvent.click(await screen.findByRole('button', { name: answer }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  };
  await closeOthers('Keep editing');
  expect(tabs()).toEqual(['kept.ts', 'brief', 'other.ts']);
  await closeOthers('Discard');
  await waitFor(() => expect(tabs()).toEqual(['kept.ts']));
});

it('preserves Windows line endings when the textarea inserts a line', async () => {
  worker.draft = withText(1, 'one\r\ntwo');
  await openEditor();
  await userEvent.type(field(), '{enter}three');
  await userEvent.click(save());
  await waitFor(() => expect(save()).toHaveTextContent('Saved'));
  expect(atob(stored().files[0]!.contentBase64)).toBe('one\r\ntwo\r\nthree');
});

async function conflict(removed: boolean, readHeadline = () => btoa('new headline')) {
  const notes = (text: string) => ({ path: 'notes.txt', contentBase64: btoa(text) });
  worker.draft = { ...stored(), files: [...stored().files, notes('notes')] };
  const view = await openEditor();
  await userEvent.type(field(), ' mine');
  await userEvent.click(screen.getByTestId('artifact-file'));
  await userEvent.click(await screen.findByTestId('artifact-file-notes.txt'));
  await userEvent.type(field(), ' mine');
  const next = withText(2, 'new headline');
  Object.defineProperty(next.files[0]!, 'contentBase64', { get: readHeadline });
  worker.draft = removed ? next : { ...next, files: [...next.files, notes('new notes')] };
  await userEvent.click(save());
  return { view, banner: await screen.findByTestId('artifact-library-stale-banner') };
}

it('compares both edited files before overwriting either', async () => {
  const { banner } = await conflict(false);
  expect(banner).toHaveTextContent(/new headline.*one mine/);
  expect(banner).toHaveTextContent(/new notes.*notes mine/);
});

it('can discard a removed file and save the rest', async () => {
  const { banner } = await conflict(true);
  expect(banner).toHaveTextContent(/notes.txt was deleted/);
  await userEvent.click(screen.getByRole('button', { name: /Save remaining files/ }));
  await waitFor(() => expect(save()).toHaveTextContent('Saved'));
  expect(stored().files).toEqual([{ path: 'brief.md', contentBase64: btoa('one mine') }]);
});

it('recovers text typed into a deleted file during save after reopening', async () => {
  const { view } = await conflict(true);
  const release = holdSave();
  await userEvent.click(screen.getByRole('button', { name: /Save remaining files/ }));
  await userEvent.type(field(), ' later');
  release();
  await waitFor(() => expect(stored().revision).toBe(3));
  view.unmount();
  show();
  await screen.findByTestId('artifact-library-editor');
  expect(screen.getByTestId('artifact-library-stale-banner')).toHaveTextContent(
    /notes.txt was deleted.*notes mine later/,
  );
  await userEvent.click(screen.getByTestId('artifact-library-stale-discard'));
  expect(field()).toHaveValue('one mine');
});

it('uses the dominant LF ending in a mixed file', async () => {
  worker.draft = withText(1, 'one\r\ntwo\nthree\nfour');
  await openEditor();
  await userEvent.type(field(), '{enter}five');
  await userEvent.click(save());
  await waitFor(() => expect(save()).toHaveTextContent('Saved'));
  expect(atob(stored().files[0]!.contentBase64)).toBe('one\ntwo\nthree\nfour\nfive');
});

it('does not read the other file again while editing a conflict', async () => {
  let reads = 0;
  const { banner } = await conflict(false, () => {
    reads++;
    return btoa('new headline');
  });
  const before = reads;
  expect(before).toBeGreaterThan(0);
  await userEvent.type(field(), ' later');
  expect(banner).toHaveTextContent('notes mine later');
  expect(reads).toBe(before);
});
