/** From the line above the message box to the worktrees being gone. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { WorktreeSpace } from '@qlan-ro/mainframe-types';
import { DiskRow } from '@/features/chat/composer/strips/DiskRow';
import { FreeUpSpaceDialog } from '../FreeUpSpaceDialog';
import { WorktreeSpaceRow } from '../WorktreeSpaceRow';

const GB = 1_000_000_000;
const row = (title: string, gb: number, reason?: string): WorktreeSpace => ({
  path: `/wt/${title}`,
  title,
  bytes: gb * GB,
  stays: reason ? { reason, usedThisWeek: reason === 'used this week' } : null,
});

let worktrees: WorktreeSpace[];
let refused: Record<string, string>;
const deleted: string[] = [];

beforeEach(() => {
  refused = {};
  deleted.length = 0;
  worktrees = [
    row('Tokens', 6),
    row('Checkout', 4),
    row('Images', 3),
    row('Icons', 2),
    row('Fonts', 1.5),
    row('Fees', 2, '3 files not committed'),
    row('Passkey', 1, 'used this week'),
  ];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method !== 'POST') return Response.json({ success: true, data: { measuring: false, worktrees } });
    const { path } = JSON.parse(String(init.body)) as { path: string };
    const error = refused[path];
    if (error) return Response.json({ success: false, error }, { status: 409 });
    deleted.push(path);
    worktrees = worktrees.filter((worktree) => worktree.path !== path);
    return Response.json({ success: true });
  });
});

it('names what is left and what old worktrees take, and deletes only those that can go', async () => {
  render(
    <>
      <DiskRow port={1} freeBytes={6 * GB} />
      <FreeUpSpaceDialog />
    </>,
  );
  expect(await screen.findByText('6 GB left on this Mac. Old worktrees take 17 GB')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Free up space…' }));

  const go = await screen.findByTestId('free-space-can-go');
  expect(within(go).queryByText('Icons')).toBeNull();
  await userEvent.click(within(go).getByRole('button', { name: '2 more' }));
  expect(within(go).getByText('Icons')).toBeVisible();
  const stay = screen.getByTestId('free-space-stay');
  expect(stay).toHaveTextContent('2 stay');
  expect(within(stay).getByText('3 files not committed')).toBeVisible();
  expect(within(stay).queryByText('Passkey')).toBeNull();
  expect(within(stay).getByRole('button', { name: '1 used this week' })).toBeVisible();

  await userEvent.click(screen.getByRole('button', { name: 'Delete 5, free 17 GB' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(deleted).toEqual(['Tokens', 'Checkout', 'Images', 'Icons', 'Fonts'].map((title) => `/wt/${title}`));
  expect(await screen.findByText('6 GB left on this Mac')).toBeVisible();
});

it('says why one stayed after all, and keeps the window open', async () => {
  worktrees = [row('Tokens', 6), row('Checkout', 4)];
  refused = { '/wt/Tokens': 'a session works in it' };
  render(
    <>
      <WorktreeSpaceRow port={1} />
      <FreeUpSpaceDialog />
    </>,
  );
  expect(await screen.findByText('2 worktrees, 10 GB')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Free up space…' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Delete 2, free 10 GB' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('One stayed. “Tokens”: a session works in it');
  expect(deleted).toEqual(['/wt/Checkout']);
  expect(await screen.findByText('1 can go')).toBeVisible();
});
