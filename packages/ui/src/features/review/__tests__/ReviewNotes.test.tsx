import { composeMessage } from '@/features/chat/composer/draft-content/compose-message';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
/** Notes in Review, over the real diff editor: on their lines, across files and openings, sent together. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { openSearchPanel } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { ApiRequestError } from '@/lib/api/http';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useOverlaysStore } from '@/store/overlays';
import { ReviewPanel } from '../ReviewPanel';
import { usePendingNotesStore } from '@/features/editor/inline-comments/pending-notes-store';

const git = vi.hoisted(() => ({
  getGitWorkingTree: vi.fn(),
  getWorkingStat: vi.fn(),
  getGitBranch: vi.fn(),
  getBranchDiffs: vi.fn(),
  getWorkingDiff: vi.fn(),
  gitCommit: vi.fn(),
  gitWriteCommitMessage: async () => null,
}));
const sendMessage = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
const active = vi.hoisted(() => ({ thread: 'chat-1' }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/lib/api/git', () => git);
vi.mock('@/lib/api/files', () => ({
  getFileForView: async (_port: number, _project: string, file: string) => {
    const content = disk[file] ?? committed[file];
    if (content === undefined) throw new ApiRequestError('File not found', [], 404);
    return { content, external: false };
  },
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: active.thread, noProject: false }),
}));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => active.thread }));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', async (original) => {
  const { chatControllerRegistry } =
    await original<typeof import('@/features/sessions/runtime/chat-controller-registry')>();
  return {
    chatControllerRegistry: {
      get: chatControllerRegistry.get.bind(chatControllerRegistry),
      getOrCreate: () => ({ sendMessage, getState: () => ({}) }),
    },
  };
});
vi.mock('@assistant-ui/react', async (orig) => ({
  ...(await orig<object>()),
  useAui: () => ({}),
  useAuiState: () => false,
}));

const disk: Record<string, string> = {};
const committed: Record<string, string> = {};
const setOpen = (open: boolean) => act(async () => useOverlaysStore.getState().setReviewOpen(open));
const byId = (id: string) => screen.getByTestId(id);
const click = (id: string) => act(async () => void fireEvent.click(byId(id)));
const typeInNote = (text: string) => fireEvent.change(byId('editor-comment-widget-input'), { target: { value: text } });
const noteRows = () => document.querySelectorAll('[data-testid^="editor-note-row-"]');
/** Selects a file and opens (or adds) the note on a 1-based line of its new side. */
async function openLine(file: string, line: number) {
  await click(`review-file-row-${file}`);
  await waitFor(() => expect(byId('editor-diff')).toHaveTextContent(disk[file]!.split('\n')[0]!));
  fireEvent.click(document.querySelectorAll('.cm-comment-gutter-add')[line - 1]!);
}
async function addNote(file: string, line: number, text: string) {
  await openLine(file, line);
  typeInNote(text);
  await click('editor-comment-widget-save');
}
async function reopen() {
  await setOpen(false);
  expect(screen.queryByTestId('review-modal')).toBeNull();
  await setOpen(true);
  await screen.findByTestId('editor-diff');
}

beforeEach(async () => {
  vi.clearAllMocks();
  useDraftContent.setState({ byThread: {} });
  act(() => useOverlaysStore.getState().setReviewOpen(false));
  usePendingNotesStore.setState({ bySession: {} });
  active.thread = 'chat-1';
  Object.assign(disk, { 'a.ts': 'a one\na two\na three', 'b.ts': 'b one\nb two' });
  git.getGitWorkingTree.mockImplementation(async () => ({
    files: Object.keys(disk).map((path) => ({ path, status: 'M' })),
  }));
  git.getWorkingStat.mockResolvedValue({ files: [], totalAdditions: 0, totalDeletions: 0 });
  git.getGitBranch.mockResolvedValue({ branch: 'feat/x' });
  git.getWorkingDiff.mockImplementation(async (_port: number, _project: string, file: string) => ({
    original: 'old',
    modified: disk[file] ?? '',
  }));
  sendMessage.mockResolvedValue(undefined);
  render(<ReviewPanel />, { wrapper: TooltipProvider });
  await setOpen(true);
  await screen.findByTestId('editor-diff');
});

it('keeps notes on their lines, and adds every file to the draft', async () => {
  expect(byId('review-notes-hint')).toBeInTheDocument();
  await addNote('a.ts', 2, 'rename this');
  await addNote('b.ts', 1, 'and this');
  expect(sendMessage).not.toHaveBeenCalled();
  expect(byId('message-comments')).toHaveTextContent('2 comments in 2 files');

  await openLine('a.ts', 2);
  expect(byId('editor-comment-widget-input')).toHaveValue('rename this');
  expect(screen.queryByTestId('editor-comment-widget-send')).toBeNull();
  typeInNote('rename it');
  await click('editor-comment-widget-save');
  expect(draftItemsOf(active.thread)).toMatchObject([
    { filePath: 'a.ts', note: 'rename it' },
    { filePath: 'b.ts', note: 'and this' },
  ]);
  expect(sendMessage).not.toHaveBeenCalled();
});
it('comments from the keyboard: Enter takes the cursor’s line or the selected ones, and opens a note there', async () => {
  const view = EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-merge-b')!)!;
  const enterOn = (anchorLine: number, headLine = anchorLine) => {
    const { doc } = view.state;
    act(() => view.dispatch({ selection: { anchor: doc.line(anchorLine).from, head: doc.line(headLine).from } }));
    fireEvent.keyDown(view.contentDOM, { key: 'Enter', keyCode: 13 });
  };
  enterOn(3);
  typeInNote('on three');
  await click('editor-comment-widget-save');
  enterOn(3);
  expect(byId('editor-comment-widget-input')).toHaveValue('on three');
  await click('editor-comment-widget-save');
  // The end of the selection is before line 3, which is not part of it.
  enterOn(1, 3);
  typeInNote('on one and two');
  await click('editor-comment-widget-save');
  enterOn(1, 3);
  expect(byId('editor-comment-widget-input')).toHaveValue('on one and two');
  await click('editor-comment-widget-save');
  expect(draftItemsOf(active.thread)).toMatchObject([
    { startLine: 3, lineContent: 'a three' },
    { startLine: 1, endLine: 2, lineContent: 'a one\na two' },
  ]);
  expect(document.querySelector('.cm-comment-gutter-add:not([tabindex="-1"])')).toBeNull();
});

it('removes a note from its card', async () => {
  await addNote('a.ts', 2, 'never mind');
  await openLine('a.ts', 2);
  await click('editor-comment-widget-remove');
  expect(noteRows()).toHaveLength(0);
  expect(screen.queryByTestId('message-comments')).toBeNull();
});

it('keeps notes, a half-written one too, while Review is closed, and only in their own session', async () => {
  await addNote('a.ts', 2, 'saved');
  await openLine('a.ts', 3);
  typeInNote('half-writ');
  await reopen();
  expect(noteRows()).toHaveLength(2);
  await openLine('a.ts', 3);
  expect(byId('editor-comment-widget-input')).toHaveValue('half-writ');

  await setOpen(false);
  active.thread = 'chat-2';
  await setOpen(true);
  await screen.findByTestId('editor-diff');
  expect(noteRows()).toHaveLength(0);
});

it('lists all files and removes a note from the message', async () => {
  await addNote('a.ts', 1, 'first');
  await addNote('b.ts', 1, 'second');
  await click('message-comments');
  await click('comment-remove-' + draftItemsOf(active.thread)[0]!.id);
  expect(draftItemsOf(active.thread)).toMatchObject([{ note: 'second' }]);
});
it('moves a note with its line, and says when its line has changed or is gone', async () => {
  await addNote('a.ts', 1, 'on one');
  await addNote('a.ts', 2, 'on two');
  await addNote('a.ts', 3, 'on three');
  await addNote('b.ts', 2, 'on b');
  disk['a.ts'] = 'new\na one\na 2';
  disk['b.ts'] = 'b one\nb two\nb three';
  await reopen();

  const apart = await screen.findByTestId('review-notes-apart');
  const rows = () => within(apart).getAllByTestId(/^review-note-(?!edit|remove)/);
  // One line replaced the two, and a diff cannot tell which of them it came from.
  expect(rows().map((row) => row.querySelector('p')!.textContent)).toEqual([
    'a.ts · Line 2 has changed since you wrote this comment.',
    'a.ts · Line 3 has changed since you wrote this comment.',
  ]);
  const sent = composeMessage('', draftItemsOf(active.thread)).body;
  expect(sent).toContain('At line 2:\n```\na one\n```\non one');
  expect(sent).toContain('This code has changed since the comment was written.');
  await openLine('a.ts', 2);
  expect(byId('editor-comment-widget-input')).toHaveValue('on one');
  expect(screen.queryByTestId('editor-comment-widget-notice')).toBeNull();
});
it('keeps the editor, and a note on its line, when the file changes around it', async () => {
  await addNote('a.ts', 2, 'on two');
  const editor = byId('editor-diff');
  // The added line starts like the noted one, as neighbouring lines of code do.
  disk['a.ts'] = 'a one\na tree\na two\na three!';
  await act(async () => window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(editor).toHaveTextContent('a three!'));
  await openLine('a.ts', 3);
  expect(byId('editor-diff')).toBe(editor);
  expect(byId('editor-comment-widget-input')).toHaveValue('on two');
});

it('lets a note be edited or removed when its line, or its file, is gone', async () => {
  await addNote('a.ts', 3, 'on three');
  await addNote('b.ts', 2, 'on b');
  disk['a.ts'] = 'a one\na two';
  committed['b.ts'] = disk['b.ts']!;
  delete disk['b.ts'];
  await reopen();
  const apart = await screen.findByTestId('review-notes-apart');
  await waitFor(() => expect(apart).toHaveTextContent('Line 3 is gone.'));
  expect(apart).toHaveTextContent('b.ts · This file is not among the changes shown.');

  fireEvent.click(within(apart).getAllByText('Edit')[0]!);
  typeInNote('put it back');
  await click('editor-comment-widget-save');
  fireEvent.click(within(apart).getAllByText('Remove')[1]!);
  expect(draftItemsOf(active.thread)).toMatchObject([{ note: 'put it back', lineContent: 'a three' }]);
});
it('keeps an unfinished edit of a note whose line is gone', async () => {
  await addNote('a.ts', 3, 'on three');
  disk['a.ts'] = 'a one\na two';
  await reopen();
  const edit = async () => fireEvent.click(within(await screen.findByTestId('review-notes-apart')).getByText('Edit'));
  await edit();
  typeInNote('put it ba');
  fireEvent.keyDown(byId('editor-comment-widget-input'), { key: 'Escape' });
  expect(byId('review-notes-apart')).toHaveTextContent('put it ba');
  expect(byId('review-notes-apart')).toHaveTextContent('Edit not in your message');
  expect(draftItemsOf(active.thread)).toMatchObject([{ note: 'on three' }]);
  await reopen();
  await edit();
  expect(byId('editor-comment-widget-input')).toHaveValue('put it ba');
});
it('closes the note, not the review, on Escape in a note', async () => {
  await openLine('a.ts', 1);
  typeInNote('text');
  fireEvent.keyDown(byId('editor-comment-widget-input'), { key: 'Escape' });
  expect(screen.queryByTestId('editor-comment-widget-input')).toBeNull();
  expect(byId('review-modal')).toBeInTheDocument();
});

it.each(['find bar', 'diff'])('closes the find bar, not the review, on Escape in the %s', async (place) => {
  const diff = document.querySelector<HTMLElement>('.cm-merge-b .cm-content')!;
  act(() => void openSearchPanel(EditorView.findFromDOM(diff)!));
  const find = document.querySelector('.cm-search input')!;
  fireEvent.keyDown(place === 'diff' ? diff : find, { key: 'Escape', keyCode: 27 });
  expect(document.querySelector('.cm-search')).toBeNull();
  expect(byId('review-modal')).toBeInTheDocument();
  fireEvent.keyDown(diff, { key: 'Escape', keyCode: 27 });
  expect(screen.queryByTestId('review-modal')).toBeNull();
});

it('folds distant unchanged lines and opens them with Enter', async () => {
  const unchanged = Array.from({ length: 35 }, (_, i) => 'context ' + i).join('\n');
  disk['b.ts'] = unchanged + '\nnew';
  git.getWorkingDiff.mockResolvedValue({ original: unchanged + '\nold', modified: disk['b.ts'] });
  await click('review-file-row-b.ts');
  const buttons = await screen.findAllByRole('button', { name: /lines not changed/ });
  const firstLine = () =>
    Array.from(document.querySelectorAll('.cm-line')).filter((line) => line.textContent === 'context 1');
  expect(firstLine()).toHaveLength(0);
  fireEvent.keyDown(buttons[0]!, { key: 'Enter' });
  await waitFor(() => expect(firstLine()).toHaveLength(2));
});

it('keeps the middle of a comment visible between two changed lines', async () => {
  const middle = Array.from({ length: 16 }, (_, i) => 'steady ' + i).join('\n');
  disk['b.ts'] = 'start\n' + middle + '\nend';
  git.getWorkingDiff.mockResolvedValue({ original: 'before\n' + middle + '\nafter', modified: disk['b.ts'] });
  await click('review-file-row-b.ts');
  fireEvent.keyDown((await screen.findAllByRole('button', { name: /lines not changed/ }))[0]!, { key: 'Enter' });
  const view = EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-merge-b')!)!;
  act(() => view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }));
  fireEvent.keyDown(view.contentDOM, { key: 'Enter', keyCode: 13 });
  typeInNote('Check this whole block');
  await click('editor-comment-widget-save');
  await click('review-file-row-a.ts');
  await click('review-file-row-b.ts');
  await waitFor(() => expect(byId('editor-diff')).toHaveTextContent('steady 8'));
});
