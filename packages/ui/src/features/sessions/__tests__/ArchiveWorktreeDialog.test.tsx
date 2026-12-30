/** The keep-or-delete-worktree prompt, over the real archive bridge. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { requestWorktreeArchiveChoice, useArchivePrompt } from '../runtime/archive-confirm-bridge';
import { ArchiveWorktreeDialog } from '../ArchiveWorktreeDialog';

const check = vi.hoisted(() => vi.fn());
const merged = {
  path: '/wt/c1',
  reason: null,
  keepBranch: false,
  base: 'main',
  unmerged: [],
  unmergedCount: 0,
  helpers: 0,
  linkedFiles: [{ path: 'qa/report.html', size: 2048 }],
  changedCopies: [],
};
vi.mock('../../projects/placement/worker-client', () => ({ workerApi: async () => ({ archiveCheck: check }) }));

it.each([
  ['cancel', 'cancel'],
  ['keep-worktree', { deleteWorktree: false }],
  ['delete-worktree', { deleteWorktree: true, changedCopies: [] }],
])('asks only while an archive waits, and answers it once with %s', async (button, answer) => {
  const resolve = vi.fn(useArchivePrompt.getInitialState().resolve);
  useArchivePrompt.setState({ resolve });
  render(<ArchiveWorktreeDialog />);
  expect(screen.queryByTestId('sessions-archive-confirm-dialog')).toBeNull();

  check.mockResolvedValue(merged);
  let choice!: ReturnType<typeof requestWorktreeArchiveChoice>;
  act(() => {
    choice = requestWorktreeArchiveChoice('chat-1', '/wt/c1');
  });
  expect(screen.getByTestId('sessions-archive-confirm-dialog')).toHaveAccessibleName('Archive this session?');
  const toggle = await screen.findByRole('checkbox', { name: 'Also delete its worktree “c1”' });
  expect(toggle).not.toBeChecked();
  expect(screen.getByRole('status')).toHaveTextContent('All its work is in main. The branch goes too.');
  expect(screen.getByRole('listitem')).toHaveTextContent('qa/report.html2 KB');
  expect(screen.getByRole('button', { name: 'Archive' })).toBeVisible();
  if (button === 'delete-worktree') await userEvent.click(toggle);
  await userEvent.click(screen.getByTestId(`sessions-archive-${button}`));
  expect(await choice).toEqual(answer);
  expect(resolve).toHaveBeenCalledExactlyOnceWith(answer);
});

it('names every lost file, and hands them over with the choice to delete', async () => {
  const lost = ['.env', '.env.local', 'a.log', 'data/', 'prod.db', 'target/release/app'];
  check.mockResolvedValue({ ...merged, changedCopies: lost });
  render(<ArchiveWorktreeDialog />);
  let choice!: ReturnType<typeof requestWorktreeArchiveChoice>;
  act(() => {
    choice = requestWorktreeArchiveChoice('chat-3', '/wt/c1');
  });
  const list = await screen.findByRole('list', { name: /only here. They go too/ });
  const named = within(list).getAllByRole('listitem');
  expect(named.map((item) => item.textContent)).toEqual(lost);
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Archive and delete worktree' }));
  expect(await choice).toEqual({ deleteWorktree: true, changedCopies: lost });
});

it('keeps a shared worktree and warns about stopping a waiting session', async () => {
  check.mockResolvedValue({ ...merged, reason: 'another open session uses it' });
  render(<ArchiveWorktreeDialog />);
  act(() => {
    void requestWorktreeArchiveChoice('chat-2', '/wt/c1', undefined, 'Review', true);
  });
  expect(await screen.findByText('Another open session uses it.')).toBeVisible();
  expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Stop and archive “Review”?');
  expect(screen.getByText(/Archiving stops it/)).toBeVisible();
  expect(screen.getByText('Its worktree “c1” stays')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Stop and archive' })).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
});
