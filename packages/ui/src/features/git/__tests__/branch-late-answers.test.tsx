/** Git answers after the menu, or the dialog that asked, was closed or made way for another chat's. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
  BRANCHES,
  click,
  get,
  git,
  newSession,
  openFlyout,
  popover,
  query,
  raised,
  renderPopover,
  type,
} from './branch-popover-fixture';

/** A git call that answers when told to. */
function hold<T>() {
  let settle!: { resolve: (answer: T) => void; reject: (error: Error) => void };
  const call = new Promise<T>((resolve, reject) => (settle = { resolve, reject }));
  return { call, ...settle };
}
const otherChat = popover({ chatId: 'other', open: false });
const start = (action: string) => {
  openFlyout('feat/login');
  click(`submenu-${action}`);
};

it.each([
  ['the menu was closed', popover({ open: false })],
  ['another chat is open', otherChat],
  ['another chat’s menu is open', popover({ chatId: 'other' })],
  ['the menu is gone', <></>],
])('names the branch of a rejected push when %s', async (_when, next) => {
  const push = hold<Awaited<ReturnType<typeof git.gitPush>>>();
  git.gitPush.mockReturnValue(push.call);
  const { rerender } = await renderPopover();
  start('push');
  rerender(next);
  await act(async () => push.resolve({ status: 'rejected', message: 'non-fast-forward' }));
  await waitFor(() => expect(raised).toEqual(['error: Couldn’t push feat/login']));
  expect(query('dismiss-push')).toBeNull();
});

const conflict = { status: 'conflict', conflicts: ['a.ts'], message: 'conflict' } as const;
it.each([
  ['merge', 'gitMerge', conflict, 'Merge stopped at conflicts'],
  ['merge', 'gitPreviewMerge', [{ path: 'a.ts', status: 'UU' }], 'Couldn’t merge feat/login'],
  ['rebase', 'gitRebase', conflict, 'Rebase stopped at conflicts'],
] as const)('says how a %s ended (%s) once another chat is open', async (action, api, answer, toast) => {
  const late = hold<never>();
  git.gitPreviewMerge.mockResolvedValue([]);
  git[api].mockReturnValue(late.call);
  const { rerender } = await renderPopover();
  start(action);
  await waitFor(() => expect(git[api]).toHaveBeenCalled());
  rerender(otherChat);
  await act(async () => late.resolve(answer as never));
  await waitFor(() => expect(raised).toEqual([`error: ${toast}`]));
});

const closeDialog = () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
it.each([
  ['rename', 'gitRenameBranch', ['rename-input', 'feat/signup', 'rename-submit'], 'Couldn’t rename feat/login'],
  [
    'new-branch-from',
    'gitCreateBranch',
    ['new-branch-name', 'feat/new', 'new-branch-create'],
    'Couldn’t create feat/new',
  ],
] as const)(
  'says that %s failed when its dialog is no longer open',
  async (action, api, [field, name, submit], toast) => {
    for (const leave of ['close', 'switch chat']) {
      raised.length = 0;
      const late = hold<never>();
      git[api].mockReturnValue(late.call);
      const { rerender, unmount } = await renderPopover();
      start(action);
      type(field, name);
      click(submit);
      await waitFor(() => expect(git[api]).toHaveBeenCalled());
      if (leave === 'close') closeDialog();
      else rerender(otherChat);
      await act(async () => late.reject(new Error('fatal: a branch with this name already exists')));
      await waitFor(() => expect(raised).toEqual([`error: ${toast}`]));
      unmount();
      git[api].mockClear();
    }
  },
);

it('says that a session on a worktree’s branch couldn’t start', async () => {
  newSession.mockRejectedValue(new Error('offline'));
  await renderPopover();
  click('branch-row-topic');
  await waitFor(() => expect(raised).toEqual(['error: Couldn’t start a session on topic']));
});

it('keeps a rejected push in the row, without a toast, when the menu was opened again', async () => {
  const push = hold<Awaited<ReturnType<typeof git.gitPush>>>();
  git.gitPush.mockReturnValue(push.call);
  const { rerender } = await renderPopover();
  start('push');
  rerender(popover({ open: false }));
  rerender(popover());
  await screen.findByTestId(`git-branch-row-${BRANCHES.current}`);
  await act(async () => push.resolve({ status: 'rejected', message: 'non-fast-forward' }));
  await waitFor(() => expect(get('sync')).toHaveTextContent('Retry push to feat/login'));
  expect(raised).toEqual([]);
});
