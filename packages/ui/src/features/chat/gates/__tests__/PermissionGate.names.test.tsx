/** Two different files never read the same, on the card or in its reader. */
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { gate, press, show, showRest } from './gate-fixture';

/** Text as a browser draws it outside `pre`: runs of spaces are one, and those at the ends are gone. */
const drawn = (element: Element | null | undefined) =>
  element?.textContent.replace(/[ \t\r\n\f]+/g, ' ').replace(/^ | $/g, '');
const title = () => drawn(screen.getByTestId('gate-head-title'));
const edit = (file_path: string) => ({ file_path, old_string: 'one', new_string: 'one' });
const change = (path: unknown, type = 'update', move_path: string | null = null) => ({
  path,
  kind: { type, ...(type === 'update' && { move_path }) },
  diff: '',
});
const codex = (...changes: object[]) => gate({ changes }, { toolName: 'file_change' });

/** Nothing is laid out, so the request is read in the dialog. */
function read(name: string) {
  press(showRest()!);
  return screen.getByRole('region', { name }).textContent;
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 0));
  useActiveBasesStore.setState({ bases: { projectPath: '/repo' } });
  onTestFinished(() => useActiveBasesStore.setState({ bases: {} }));
});

it.each([
  ['an ordinary file', '/repo/my notes.ts', 'my notes.ts', '/repo/my notes.ts'],
  ['a space before the name', '/repo/ file.ts', '⟨space⟩file.ts', '/repo/⟨space⟩file.ts'],
  ['a space after the name', '/repo/file.ts ', 'file.ts⟨space⟩', '/repo/file.ts⟨space⟩'],
  ['two spaces', '/repo/my  notes.ts', 'my⟨space⟩⟨space⟩notes.ts', '/repo/my⟨space⟩⟨space⟩notes.ts'],
  ['a line break', '/repo/a\nb', 'a⟨U+000A⟩b', '/repo/a⟨U+000A⟩b'],
  ['a name that forges a mark', '/repo/a⟨space⟩', 'a⟨U+27E8⟩space⟩', '/repo/a⟨U+27E8⟩space⟩'],
  ['a folder called ~', '/repo/~/.zshrc', '/repo/~/.zshrc', '/repo/~/.zshrc'],
  ['the home folder', '~/.zshrc', '~/.zshrc', '~/.zshrc'],
  ['a way out of the folder', '/repo/../etc/hosts', '/repo/../etc/hosts', '/repo/../etc/hosts'],
  ['a way up inside it', '/repo/a/../b', 'a/../b', '/repo/a/../b'],
  ['a slash at the end', '/repo/a/', 'a/', '/repo/a/'],
  ['a file named from a folder the agent didn’t say', 'src/a.ts', './src/a.ts', 'src/a.ts'],
  ['no name', '', 'a file ⟨no name⟩', 'a file ⟨no name⟩'],
])('names %s so that it reads like no other', (_what, path, onCard, inReader) => {
  show(gate(edit(path), { toolName: 'Edit' }));
  expect(title()).toBe(`Edit ${onCard}`);
  expect(read('the change')).toBe(`Edit ${inReader}\nNo lines change.`);
});

it.each([
  ['a space before it', '/repo/a', '/repo/ b', 'Move a → ⟨space⟩b', 'Move /repo/a → /repo/⟨space⟩b'],
  ['an arrow in the file', '/repo/a → b', '/repo/c', 'Move a ⟨U+2192⟩ b → c', 'Move /repo/a ⟨U+2192⟩ b → /repo/c'],
  ['no name', '/repo/a', '', 'Move a → a file ⟨no name⟩', 'Move /repo/a → a file ⟨no name⟩'],
])('says where a file moves to, with %s', (_what, from, to, onCard, inReader) => {
  show(codex(change(from, 'update', to)));
  expect(title()).toBe(onCard);
  expect(read('the change')?.split('\n')[0]).toBe(inReader);
});

it('names each of several files the same way', () => {
  show(codex(change('/repo/a'), change('/repo/ a'), change('/repo/a', 'update', '/repo/b  c'), change(undefined)));
  expect(screen.getAllByRole('heading').map(drawn)).toEqual([
    'Edit a',
    'Edit ⟨space⟩a',
    'Move a → b⟨space⟩⟨space⟩c',
    'Edit a file ⟨no name⟩',
  ]);
});

it('names the file of a request with no change to show, and the folder an edit asks for', () => {
  const { next } = show(gate({ notebook_path: '/repo/ a.ipynb' }, { toolName: 'NotebookEdit' }));
  expect(screen.getByText('NotebookEdit: /repo/⟨space⟩a.ipynb')).toBeVisible();
  expect(read('the request')).toBe('NotebookEdit: /repo/⟨space⟩a.ipynb');

  next(gate({ changes: [], grantRoot: '/repo/a ' }, { id: 'r2', toolName: 'file_change' }));
  expect(screen.getByTestId('chat-permission-folder')).toHaveTextContent('anywhere in /repo/a⟨space⟩ for this session');
});
