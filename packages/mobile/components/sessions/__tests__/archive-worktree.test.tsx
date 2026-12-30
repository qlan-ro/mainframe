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
  expect(archives()).toEqual(undo ? [] : ['POST /api/chats/Plans/archive-idle']);
  expect(row('Plans') === null).toBe(!undo);
  expect(stored('aside') !== undefined).toBe(undo);
});

it.each([
  ['the side chat', 'GET /api/chats/aside', true],
  ['the session', 'GET /api/chats/Plans', true],
  ['the session, out of touch', 'GET /api/chats/Plans', false],
])('stops no work that starts while the phone waits for %s', async (_name, held, connected) => {
  await start([inWorktree({ sideChatId: 'aside' }), sideChat]);
  swipe('Plans');
  await pressLast('Archive');
  await pass(1000);
  const release = worker.hold(held);
  await pass(6000);
  if (!connected) act(() => worker.dropSockets());
  act(() => worker.update({ id: 'Plans', displayStatus: 'working', updatedAt: '2026-12-01T11:00:00.000Z' }));
  release();
  await pass(100);
  expect(worker.stopped).toEqual([]);
});

it('archives nothing after Undo on a worker too old to check first', async () => {
  worker.old = true;
  await start([inWorktree({ sideChatId: 'aside' }), sideChat]);
  swipe('Plans');
  await pressLast('Archive');
  await pass(7000);
  expect(stored('Plans')?.status).toBe('active');
  expect(stored('aside')).toBeDefined();
  expect(alert).toHaveBeenCalledWith(
    'Could not archive session',
    'This worker can’t check that the session is still idle. Update Mainframe on it, then try again.',
  );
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

const safe = {
  path: '/garden/.worktrees/plans',
  reason: null,
  keepBranch: false,
  base: 'main',
  unmerged: [],
  unmergedCount: 0,
  helpers: 0,
  linkedFiles: [{ path: 'qa/report.html', size: 2048 }],
  changedCopies: [],
};
/** Opens the sheet with this answer to the worker's safety check. */
async function ask(check?: FakeWorker['archiveCheck']) {
  await start([inWorktree()]);
  worker.archiveCheck = check;
  swipe('Plans');
  await pass(0);
}

it.each([
  ['nothing would be lost', safe, 'Worktree “plans”. All its work is in main. The branch goes too.', true],
  [
    'its branch stays',
    { ...safe, keepBranch: true, unmerged: ['Round it'], unmergedCount: 1 },
    'One commit isn’t in main: “Round it”. The branch stays, so you keep it.',
    true,
  ],
  [
    'another session uses it',
    { ...safe, reason: 'another open session uses it' },
    'Worktree “plans” stays. Another open session uses it.',
    false,
  ],
  [
    'it checked another folder',
    { ...safe, path: '/garden' },
    'Worktree “plans” stays. Mainframe couldn’t check it.',
    false,
  ],
  ['it could not check', undefined, 'Worktree “plans” stays. Mainframe couldn’t check it.', false],
])('offers to delete a worktree only when the worker says it is safe: %s', async (_name, check, says, offered) => {
  await ask(check);
  expect(screen.getByText(new RegExp(says.replaceAll('.', '\\.') + '$'))).toBeVisible();
  expect(screen.queryByRole('checkbox', { name: 'Delete worktree' }) !== null).toBe(offered);
  expect(screen.queryByText('qa/report.html') !== null).toBe(offered);
  await pressLast('Archive');
  await pass(7000);
  expect(archives()).toEqual(['POST /api/chats/Plans/archive-idle']);
});

it('names every file that stays and every one that is lost, and sends the lost ones with the archive', async () => {
  const linkedFiles = Array.from({ length: 9 }, (_, n) => ({ path: `qa/${n}.png`, size: 1 }));
  const changedCopies = ['.env', '.env.local', 'a.log', 'b.log', 'c.log', 'prod.db'];
  await ask({ ...safe, linkedFiles, changedCopies });
  expect(screen.getAllByText(/^qa\//)).toHaveLength(9);
  expect(screen.getByText('6 ignored files are only here. They go too')).toBeVisible();
  for (const file of changedCopies) expect(screen.getByText(file)).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Delete worktree' }));
  await press('Archive and delete worktree');
  expect(worker.agreed).toEqual({ changedCopies });
});

it('archives and keeps the worktree while the check still runs', async () => {
  const release = worker.hold('GET /api/chats/Plans/archive-check');
  await ask(safe);
  expect(screen.getByText(/Checking for unsaved work…$/)).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await pressLast('Archive');
  release();
  await pass(7000);
  expect(archives()).toEqual(['POST /api/chats/Plans/archive-idle']);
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
