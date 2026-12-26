/** Archiving a session that has a worktree of its own. */
import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { alert, archives, pass, press, row, sideChat, start, stored, swipe, worker } from './archive-app';
import { workerChat, type FakeWorker } from '../../../lib/__tests__/fake-worker';

const inWorktree = (change = {}) => workerChat('Plans', { worktreePath: '/garden/.worktrees/plans', ...change });
/** The sheet's own buttons come after the rows' in the page. */
const pressLast = async (name: string) => {
  fireEvent.click(screen.getAllByText(name).at(-1)!);
  await pass(0);
};

it.each([true, false])('keeps the worktree and gives an idle session its Undo time (undo %s)', async (undo) => {
  await start([inWorktree({ sideChatId: 'aside' }), sideChat]);
  swipe('Plans');
  expect(screen.getByText(/side chat is deleted/)).toBeVisible();
  await pressLast('Archive');
  expect(row('Plans')).toBeNull();
  if (undo) await press('Undo');
  await pass(7000);
  expect(archives()).toEqual(undo ? [] : ['POST /api/chats/Plans/archive']);
  expect(row('Plans') === null).toBe(!undo);
  expect(stored('aside') !== undefined).toBe(undo);
});

it('says what stops when the session starts working while the sheet is open', async () => {
  await start([inWorktree()]);
  swipe('Plans');
  expect(screen.queryByText(/Archiving stops this session/)).toBeNull();
  act(() => worker.update({ id: 'Plans', displayStatus: 'working' }));
  expect(screen.getByText(/Archiving stops this session/)).toBeVisible();
  await pressLast('Archive');
  expect(archives()).toHaveLength(1);
  expect(screen.queryByText('Undo')).toBeNull();
});

const safe = { path: '/garden/.worktrees/plans', reason: null, keepBranch: false };
/** Opens the sheet with this answer to the worker's safety check. */
async function ask(check?: FakeWorker['archiveCheck']) {
  await start([inWorktree()]);
  worker.archiveCheck = check;
  swipe('Plans');
  await pass(0);
}

it.each([
  ['nothing would be lost', safe, 'No unsaved work.', true],
  [
    'its branch stays',
    { ...safe, keepBranch: true },
    'No unsaved work. The branch has unique commits and will stay.',
    true,
  ],
  [
    'another session uses it',
    { ...safe, reason: 'another open session uses it' },
    'Keeping the worktree because another open session uses it.',
    false,
  ],
  ['it checked another folder', { ...safe, path: '/garden' }, 'Couldn’t check the worktree. It will stay.', false],
  ['it could not check', undefined, 'Couldn’t check the worktree. It will stay.', false],
])('offers to delete a worktree only when the worker says it is safe: %s', async (_name, check, says, offered) => {
  await ask(check);
  expect(screen.getByText(new RegExp(says.replaceAll('.', '\\.') + '$'))).toBeVisible();
  expect(screen.queryByRole('checkbox', { name: 'Delete worktree' }) !== null).toBe(offered);
  await pressLast('Archive');
  await pass(7000);
  expect(archives()).toEqual(['POST /api/chats/Plans/archive']);
});

it('archives and keeps the worktree while the check still runs', async () => {
  const release = worker.hold('GET /api/chats/Plans/archive-check');
  await ask(safe);
  expect(screen.getByText(/Checking worktree…$/)).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await pressLast('Archive');
  release();
  await pass(7000);
  expect(archives()).toEqual(['POST /api/chats/Plans/archive']);
});

it.each([
  ['removed', undefined],
  ['branch_kept', 'Worktree deleted, branch kept'],
  ['uncommitted_changes', 'Worktree kept'],
] as const)('deletes the worktree at once when asked, and says what was kept: %s', async (removal, notice) => {
  await ask(safe);
  worker.removal = removal;
  fireEvent.click(screen.getByRole('checkbox', { name: 'Delete worktree' }));
  await press('Archive and delete worktree');
  expect(archives()).toEqual(['POST /api/chats/Plans/archive + worktree']);
  expect(alert.mock.calls.map(([title]) => title)).toEqual(notice ? [notice] : []);
  expect(screen.queryByText('Undo')).toBeNull();
});
