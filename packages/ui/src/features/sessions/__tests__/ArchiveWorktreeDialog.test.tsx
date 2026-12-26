/** The keep-or-delete-worktree prompt, over the real archive bridge. */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { requestWorktreeArchiveChoice, useArchivePrompt } from '../runtime/archive-confirm-bridge';
import { ArchiveWorktreeDialog } from '../ArchiveWorktreeDialog';

it.each([
  ['cancel', 'cancel'],
  ['keep-worktree', { deleteWorktree: false }],
  ['delete-worktree', { deleteWorktree: true }],
])('asks only while an archive waits, and answers it once with %s', async (button, answer) => {
  const resolve = vi.fn(useArchivePrompt.getInitialState().resolve);
  useArchivePrompt.setState({ resolve });
  render(<ArchiveWorktreeDialog />);
  expect(screen.queryByTestId('sessions-archive-confirm-dialog')).toBeNull();

  let choice!: ReturnType<typeof requestWorktreeArchiveChoice>;
  act(() => {
    choice = requestWorktreeArchiveChoice('chat-1', '/wt/c1');
  });
  expect(screen.getByTestId('sessions-archive-confirm-dialog')).toHaveAccessibleName('Archive this session?');
  expect(screen.getAllByRole('button').map((action) => action.textContent)).toEqual([
    'Cancel',
    'Archive, keep worktree',
    'Archive and delete worktree',
  ]);

  await userEvent.click(screen.getByTestId(`sessions-archive-${button}`));
  expect(await choice).toEqual(answer);
  expect(resolve).toHaveBeenCalledExactlyOnceWith(answer);
});
