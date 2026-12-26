import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NewBranchDialog, type NewBranchDialogProps } from '../NewBranchDialog';

const onCreate = vi.fn(async () => {});
const dialog = (props: Partial<NewBranchDialogProps> = {}) => (
  <NewBranchDialog
    open
    onOpenChange={vi.fn()}
    localBranches={['main', 'develop']}
    remoteBranches={[]}
    currentBranch="main"
    sessionsHere={{ folderName: 'atlas-web', others: 0 }}
    onCreate={onCreate}
    {...props}
  />
);
const field = (name: string) => screen.getByTestId(`git-new-branch-${name}`);

it.each([
  ['', 'Branch name is required'],
  ['   ', 'Start with a letter or number. Use letters, numbers, /, _, . or -.'],
  ['-starts-with-dash', 'Start with a letter or number. Use letters, numbers, /, _, . or -.'],
  ['/starts-with-slash', 'Start with a letter or number. Use letters, numbers, /, _, . or -.'],
  ['has space', undefined],
  ['has~tilde', 'Start with a letter or number. Use letters, numbers, /, _, . or -.'],
  ['main', 'Branch already exists'],
  ['a1_b', undefined],
  ['1.0.0', undefined],
  ['feature/FOO-123', undefined],
])('answers the name "%s" with the error: %s', (name, error) => {
  onCreate.mockClear();
  render(dialog());
  fireEvent.change(field('name'), { target: { value: name } });
  expect(field('create').hasAttribute('disabled')).toBe(name === '');
  fireEvent.submit(field('name').closest('form')!);
  expect(screen.queryByText(/required|Start with|exists/)?.textContent).toBe(error);
  expect(onCreate.mock.calls).toEqual(error ? [] : [[name.replace(/\s+/g, '-'), 'main']]);
});

it('offers local and remote branches to start from, with the one asked for selected', () => {
  const options = () => screen.getAllByRole('option').map((option) => option.textContent);
  const { unmount } = render(dialog());
  expect(field('start')).toHaveTextContent('main');
  fireEvent.click(field('start'));
  expect(options()).toEqual(['main', 'develop']);
  expect(screen.queryByText('Remote')).not.toBeInTheDocument();
  unmount();

  render(dialog({ startFrom: 'develop', remoteBranches: ['origin/main', 'origin/feat'] }));
  expect(field('start')).toHaveTextContent('develop');
  fireEvent.click(field('start'));
  expect(options()).toEqual(['main', 'develop', 'origin/main', 'origin/feat']);
  expect(screen.getByText('Remote')).toBeInTheDocument();
});

it.each([
  [0, 'atlas-web switches to it at once.'],
  [1, 'atlas-web switches to it at once, also for the other session that works in that folder.'],
  [2, 'atlas-web switches to it at once, also for the 2 other sessions that work in that folder.'],
])('says what %s other sessions in the folder get', (others, note) => {
  render(dialog({ sessionsHere: { folderName: 'atlas-web', others } }));
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(note);
});

const git = (kind: string, files: string[]) =>
  `error: ${kind} would be overwritten by checkout:\n${files.map((file) => `\t${file}\n`).join('')}Aborting`;
it.each([
  [
    git('Your local changes to the following files', ['src/codex.ts']),
    "Not created. src/codex.ts has changes that aren't committed, and main would overwrite them. Commit them first.",
  ],
  [
    git('Your local changes to the following files', ['a', 'b', 'c', 'd', 'e']),
    "Not created. a, b, c and 2 more have changes that aren't committed, and main would overwrite them. Commit them first.",
  ],
  [
    git('The following untracked working tree files', ['notes.md']),
    "Not created. notes.md isn't in Git yet, and main would overwrite it. Commit or move it first.",
  ],
  ["hint: something\nfatal: 'x' is not a commit", "'x' is not a commit"],
])('names the files that block the new branch: %j', async (refusal, shown) => {
  onCreate.mockRejectedValueOnce(new Error(refusal));
  render(dialog());
  fireEvent.change(field('name'), { target: { value: 'fix' } });
  fireEvent.click(field('create'));
  expect(await screen.findByRole('alert')).toHaveTextContent(shown);
});
