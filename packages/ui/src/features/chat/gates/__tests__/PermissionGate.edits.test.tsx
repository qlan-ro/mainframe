/** Which file an edit names, and what the card and its reader say when there are no lines to show. */
import { expect, it, onTestFinished, vi } from 'vitest';
import type { ReactNode } from 'react';
import { screen } from '@testing-library/react';
import type { FileBases } from '@/lib/files/file-ref';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { ChatFileBasesContext, ChatFileRevealContext } from '../../tools/chat-file-bases';
import { gate, press, show, showRest } from './gate-fixture';

const WORKTREE = '/repo/.worktrees/fix';
const IN_WORKTREE = { worktreePath: WORKTREE, projectPath: '/repo' };

function workIn(bases: FileBases) {
  useActiveBasesStore.setState({ bases });
  onTestFinished(() => useActiveBasesStore.setState({ bases: {} }));
}
const title = () => screen.getByTestId('gate-head-title').textContent;
const edit = (file_path: string) => ({ file_path, old_string: 'one', new_string: 'one' });
const change = (path: string, type: string, diff = '', move_path: string | null = null) => ({
  changes: [{ path, kind: { type, ...(type === 'update' && { move_path }) }, diff }],
});

it.each([
  ['the worktree’s own file', 'Edit', edit(`${WORKTREE}/src/a.ts`), 'Edit src/a.ts'],
  ['the same file in the main checkout', 'Edit', edit('/repo/src/a.ts'), 'Edit /repo/src/a.ts'],
  ['a file in another worktree', 'Edit', edit(`${WORKTREE}-2/src/a.ts`), `Edit ${WORKTREE}-2/src/a.ts`],
  [
    'a file that leaves for the main checkout',
    'file_change',
    change(`${WORKTREE}/src/a.ts`, 'update', '', '/repo/src/a.ts'),
    'Move src/a.ts → /repo/src/a.ts',
  ],
])('tells apart, from a chat in a worktree, %s', (_what, toolName, input, heading) => {
  workIn(IN_WORKTREE);
  show(gate(input, { toolName }));
  expect(title()).toBe(heading);
});

it('names each of several files the same way', () => {
  workIn(IN_WORKTREE);
  const paths = ['/repo/src/a.ts', `${WORKTREE}/src/a.ts`];
  const changes = paths.flatMap((path) => change(path, 'add', 'x\n').changes);
  show(gate({ changes }, { toolName: 'file_change' }));
  expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
    'Create /repo/src/a.ts +1 −0',
    'Create src/a.ts +1 −0',
  ]);
});

it('keeps the whole path for a task that works in a chat of its own', () => {
  workIn({ projectPath: '/repo' });
  show(gate(edit('/repo/src/a.ts'), { toolName: 'Edit', elsewhere: true }));
  expect(title()).toBe('Edit /repo/src/a.ts');
});

it('keeps the whole path in a tab whose folder is not known, whatever chat is open beside it', () => {
  workIn({ projectPath: '/repo' });
  const tab = (chat: ReactNode) => (
    <ChatFileRevealContext.Provider value={null}>
      <ChatFileBasesContext.Provider value={null}>{chat}</ChatFileBasesContext.Provider>
    </ChatFileRevealContext.Provider>
  );
  show(gate(edit('/repo/src/a.ts'), { toolName: 'Edit' }), 0, tab);
  expect(title()).toBe('Edit /repo/src/a.ts');
});

/** Nothing is laid out, so every part is read in the dialog, one after the other. */
function readNext(name: string) {
  press(showRest()!);
  const text = screen.getByRole('region', { name }).textContent;
  press(screen.getByRole('button', { name: "I've read it" }));
  return text;
}

const EMPTIES = 'Empties this file, or creates it empty if it doesn’t exist.';
it.each([
  ['a Write with nothing in it', 'Write', { file_path: '/repo/a.ts', content: '' }, 'Write /repo/a.ts', EMPTIES],
  ['a file Codex adds with nothing in it', 'file_change', change('/repo/a.ts', 'add'), 'Create /repo/a.ts', EMPTIES],
  ['a deleted empty file', 'file_change', change('/repo/a.ts', 'delete'), 'Delete /repo/a.ts', 'Deletes this file.'],
  [
    'a move alone',
    'file_change',
    change('/repo/a.ts', 'update', '\n\nMoved to: /repo/b.ts', '/repo/b.ts'),
    'Move /repo/a.ts → /repo/b.ts',
    'Moves this file. Its lines stay the same. Replaces a file already at the new path.',
  ],
  [
    'an edit of every match into itself',
    'Edit',
    { ...edit('/repo/a.ts'), replace_all: true },
    'Edit /repo/a.ts',
    'No lines change.',
  ],
])('says what happens, on the card and in the reader, for %s', (_what, toolName, input, heading, said) => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 0));
  show(gate(input, { toolName }));
  expect(title()).toBe(heading);
  expect(screen.getByTestId('chat-permission-edits').textContent).toBe(said);
  expect(readNext('the change')).toBe(`${heading}\n${said}`);
});

it.each([
  ['add', '/repo/b.ts', 'first\nsecond\n', null, 'Replaces this file if it already exists.'],
  ['update', '/repo/a.ts', '@@ -1 +1 @@\n-first\n+second\n', '/repo/b.ts', 'Replaces a file already at the new path.'],
])('says that Codex can replace a file, beside the lines of an %s', (type, path, diff, movedTo, said) => {
  show(gate(change(path, type, diff, movedTo), { toolName: 'file_change' }));
  expect(screen.getByText(said)).toBeVisible();
  expect(screen.getByTestId('chat-permission-diff')).toHaveTextContent('second');
});

it('names the notebook a cell edit changes', () => {
  show(gate({ notebook_path: '/repo/quota.ipynb', new_source: '' }, { toolName: 'NotebookEdit' }));
  expect(screen.getByText('NotebookEdit: /repo/quota.ipynb')).toBeVisible();
});

it('warns of the whole folder in the reader as on the card', () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 0));
  const input = { ...change('/work/shared/a.ts', 'add', 'x\n'), grantRoot: '/work/shared' };
  show(gate(input, { toolName: 'file_change' }));
  readNext('the change');

  const warning = 'Accepting may also let the agent write anywhere in /work/shared for this session.';
  expect(screen.getByTestId('chat-permission-folder').textContent).toBe(warning);
  expect(readNext('the folder')).toBe(warning);
});
