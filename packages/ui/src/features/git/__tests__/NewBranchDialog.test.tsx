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
