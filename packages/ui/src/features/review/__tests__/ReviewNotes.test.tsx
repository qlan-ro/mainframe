/** Notes in Review, over the real diff editor: on their lines, across files and openings, sent together. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import type { AppendMessage } from '@assistant-ui/react';
import { failUnsent, holdUnsent, unsentIdOf } from '@/features/chat/composer/unsent/unsent-store';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useOverlaysStore } from '@/store/overlays';
import { ReviewPanel } from '../ReviewPanel';
import { useReviewNotesStore } from '../review-notes-store';

const git = vi.hoisted(() => ({
  getGitWorkingTree: vi.fn(),
  getWorkingStat: vi.fn(),
  getGitBranch: vi.fn(),
  getBranchDiffs: vi.fn(),
  getWorkingDiff: vi.fn(),
  gitCommit: vi.fn(),
}));
const sendMessage = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
const active = vi.hoisted(() => ({ thread: 'chat-1' }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/lib/api/git', () => git);
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: active.thread, noProject: false }),
}));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => active.thread }));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => ({ sendMessage, getState: () => ({}) }) },
}));
vi.mock('@assistant-ui/react', async (orig) => ({ ...(await orig<object>()), useAui: () => ({}) }));

const disk: Record<string, string> = {};
const setOpen = (open: boolean) => act(async () => useOverlaysStore.getState().setReviewOpen(open));
const byId = (id: string) => screen.getByTestId(id);
const click = (id: string) => act(async () => void fireEvent.click(byId(id)));
const typeInNote = (text: string) => fireEvent.change(byId('editor-comment-widget-input'), { target: { value: text } });
const dots = () => document.querySelectorAll('.cm-comment-gutter-marker');
const sentText = () => sendMessage.mock.calls[0]![0].content[0].text as string;

/** Selects a file and opens (or adds) the note on a 1-based line of its new side. */
async function openLine(file: string, line: number) {
  await click(`review-file-row-${file}`);
  await waitFor(() => expect(byId('editor-diff')).toHaveTextContent(disk[file]!.split('\n')[0]!));
  fireEvent.click(document.querySelectorAll('.cm-comment-gutter-add, .cm-comment-gutter-marker')[line - 1]!);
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
  act(() => useOverlaysStore.getState().setReviewOpen(false));
  useReviewNotesStore.setState({ bySession: {} });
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

it('keeps notes on their lines, and sends those of every file in one message', async () => {
  expect(byId('review-notes-hint')).toBeInTheDocument();
  await addNote('a.ts', 2, 'rename this');
  await addNote('b.ts', 1, 'and this');
  expect(sendMessage).not.toHaveBeenCalled();
  expect(byId('editor-submit-review')).toHaveTextContent('2 comments in 2 files');

  await openLine('a.ts', 2);
  expect(byId('editor-comment-widget-input')).toHaveValue('rename this');
  expect(screen.queryByTestId('editor-comment-widget-send')).toBeNull();
  typeInNote('rename it');
  await click('editor-submit-review-btn');

  expect(sendMessage).toHaveBeenCalledTimes(1);
  expect(sentText()).toBe(
    '**Code annotations**\n\nFile: `a.ts`\n\nAt line 2:\n```\na two\n```\nrename it\n\n' +
      'File: `b.ts`\n\nAt line 1:\n```\nb one\n```\nand this',
  );
  expect(dots()).toHaveLength(0);
  expect(screen.queryByTestId('editor-submit-review')).toBeNull();
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Sent to the agent');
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
  await click('editor-submit-review-btn');
  expect(sentText()).toContain('At line 3:\n```\na three\n```\non three');
  expect(sentText()).toContain('```\na one\na two\n```\non one and two');
  expect(document.querySelector('.cm-comment-gutter-add:not([tabindex="-1"])')).toBeNull();
});

it('removes a note from its card', async () => {
  await addNote('a.ts', 2, 'never mind');
  await openLine('a.ts', 2);
  await click('editor-comment-widget-remove');
  expect(dots()).toHaveLength(0);
  expect(screen.queryByTestId('editor-submit-review')).toBeNull();
});

it('keeps notes, a half-written one too, while Review is closed, and only in their own session', async () => {
  await addNote('a.ts', 2, 'saved');
  await openLine('a.ts', 3);
  typeInNote('half-writ');
  await reopen();
  expect(dots()).toHaveLength(2);
  await openLine('a.ts', 3);
  expect(byId('editor-comment-widget-input')).toHaveValue('half-writ');

  await setOpen(false);
  active.thread = 'chat-2';
  await setOpen(true);
  await screen.findByTestId('editor-diff');
  expect(dots()).toHaveLength(0);
});

it('keeps every note when sending fails, and sends them on another try', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await addNote('a.ts', 2, 'rename this');
  sendMessage.mockRejectedValueOnce(new Error('offline'));
  await click('editor-submit-review-btn');
  expect(toast.error).toHaveBeenCalledWith('Failed to send review', { description: 'offline' });
  expect(toast.success).not.toHaveBeenCalled();
  expect(dots()).toHaveLength(1);
  await click('editor-submit-review-btn');
  expect(sendMessage).toHaveBeenCalledTimes(2);
  expect(dots()).toHaveLength(0);
});

it('hands the notes over to the unsent message its session shows, and does not say it was sent', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await addNote('a.ts', 2, 'rename this');
  sendMessage.mockImplementationOnce(async (message: AppendMessage) => {
    const id = holdUnsent({ id: unsentIdOf(message), threadId: 'chat-1', existingSession: true });
    failUnsent(id, new Error('offline'));
    throw new Error('offline');
  });
  await click('editor-submit-review-btn');
  expect(dots()).toHaveLength(0);
  expect(toast.success).not.toHaveBeenCalled();
});

it('sends once, and keeps what was edited or added while it was going out', async () => {
  await addNote('a.ts', 1, 'first');
  await addNote('a.ts', 2, 'second');
  let arrive!: () => void;
  sendMessage.mockReturnValueOnce(new Promise<void>((resolve) => (arrive = resolve)));
  await click('editor-submit-review-btn');
  expect(byId('editor-submit-review-btn')).toBeDisabled();
  await openLine('a.ts', 2);
  typeInNote('second, but better');
  await act(async () => arrive());
  expect(byId('editor-submit-review')).toHaveTextContent('1 comment');
  expect(byId('editor-comment-widget-input')).toHaveValue('second, but better');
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
  await openLine('a.ts', 2);
  expect(byId('editor-comment-widget-input')).toHaveValue('on one');
  expect(screen.queryByTestId('editor-comment-widget-notice')).toBeNull();

  await click('editor-submit-review-btn');
  expect(sentText()).toContain('At line 2:\n```\na one\n```\non one\n\n---');
  expect(sentText()).toContain('```\na two\n```\non two\n\n(This code has changed since the comment was written.');
  expect(sentText()).toMatch(/on b$/);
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
  const kept = disk['b.ts']!;
  delete disk['b.ts'];
  git.getWorkingDiff.mockImplementation(async (_port: number, _project: string, file: string) => ({
    original: 'old',
    modified: disk[file] ?? kept,
  }));
  await reopen();
  const apart = await screen.findByTestId('review-notes-apart');
  await waitFor(() => expect(apart).toHaveTextContent('Line 3 is gone.'));
  expect(apart).toHaveTextContent('b.ts · This file is not among the changes shown.');

  fireEvent.click(within(apart).getAllByText('Edit')[0]!);
  typeInNote('put it back');
  await click('editor-comment-widget-save');
  fireEvent.click(within(apart).getAllByText('Remove')[1]!);
  await click('editor-submit-review-btn');
  expect(sentText()).toBe(
    'File: `a.ts`\n\nAt line 3:\n```\na three\n```\nput it back\n\n(This code is no longer in the file.)',
  );
});

it('closes the note, not the review, on Escape in a note', async () => {
  await openLine('a.ts', 1);
  typeInNote('text');
  fireEvent.keyDown(byId('editor-comment-widget-input'), { key: 'Escape' });
  expect(screen.queryByTestId('editor-comment-widget-input')).toBeNull();
  expect(byId('review-modal')).toBeInTheDocument();
});
