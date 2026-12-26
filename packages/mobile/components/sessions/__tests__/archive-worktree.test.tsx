/** Archiving a session that has a worktree of its own. */
import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { alert, archives, pass, press, row, sideChat, start, stored, swipe, worker } from './archive-app';
import { workerChat } from '../../../lib/__tests__/fake-worker';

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

it.each([
  ['removed', undefined],
  ['branch_kept', 'Worktree deleted, branch kept'],
  ['uncommitted_changes', 'Worktree kept'],
] as const)('deletes the worktree at once when asked, and says what was kept: %s', async (removal, notice) => {
  await start([inWorktree()]);
  worker.removal = removal;
  swipe('Plans');
  await act(async () => fireEvent.click(screen.getByRole('checkbox')));
  await press('Archive and delete');
  expect(archives()).toEqual(['POST /api/chats/Plans/archive + worktree']);
  expect(alert.mock.calls.map(([title]) => title)).toEqual(notice ? [notice] : []);
  expect(screen.queryByText('Undo')).toBeNull();
});
