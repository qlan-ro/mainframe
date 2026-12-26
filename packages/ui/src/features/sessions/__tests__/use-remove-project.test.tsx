import { add } from '@/features/chat/outbox/__tests__/outbox-kit';
import { useOutbox } from '@/features/chat/outbox/outbox';
import { hold, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSidebarPrefs } from '@/store/sidebar-prefs';

const { removeProject, requestConfirm, toast } = vi.hoisted(() => ({
  removeProject: vi.fn(),
  requestConfirm: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api/projects', () => ({ removeProject }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm }));
/** Answers the question. A failed action leaves it open, and the person then cancels. */
const answer = (yes: boolean) => async (question: { action: () => Promise<unknown> }) => {
  if (!yes) return false;
  return question.action().then(
    () => true,
    () => false,
  );
};
vi.mock('../runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import type { SidebarProject } from '../sidebar/sidebar-projects';
import { useRemoveProject } from '../use-remove-project';

const PROJECT: SidebarProject = { id: 'p1', name: 'alpha', path: '/alpha', createdAt: '', lastOpenedAt: '' };
const removeFromList = vi.fn();

/** Removes p1, whose chat `opened` is in the sidebar's list until the daemon answers. */
async function remove(project = PROJECT) {
  let chats = ['opened'];
  removeProject.mockImplementationOnce(async () => void (chats = []));
  const { result } = renderHook(() => useRemoveProject(removeFromList, (id) => (id === 'p1' ? chats : [])));
  await act(() => result.current(project));
}
const prefs = useSidebarPrefs.getState;
const kept = () => ({
  sidebar: [Object.keys(prefs().folded), prefs().pinnedProjects, prefs().hiddenProjects],
  unsent: useOutbox.getState().records.map(({ chat }) => chat),
});

beforeEach(() => {
  vi.resetAllMocks();
  const both = ['p1', 'p2'];
  useSidebarPrefs.setState({ folded: { p1: false, p2: true }, pinnedProjects: both, hiddenProjects: both });
  resetOutbox();
  for (const [chatId, projectId] of [
    ['opened', 'p1'],
    ['never-opened', 'p1'],
    ['elsewhere', 'p2'],
  ] as const) {
    const message = { messageId: `m-${chatId}`, chatId, uuid: 'u', content: 'held', timestamp: '2026-11-25T10:00:00Z' };
    hold(chatId, message, { projectId });
  }
  const draft = { text: 'x', items: [], attachments: [], references: {} };
  for (const chat of ['opened', 'elsewhere']) add({ chat, draft });
});

it('removes a project with its sidebar choices and everything waiting in its chats, and nothing of another', async () => {
  requestConfirm.mockImplementation(answer(true));
  await remove();

  expect(removeProject).toHaveBeenCalledExactlyOnceWith(31415, 'p1');
  expect(removeFromList).toHaveBeenCalledExactlyOnceWith('p1');
  expect(kept()).toEqual({ sidebar: [['p2'], ['p2'], ['p2']], unsent: ['elsewhere', 'elsewhere'] });
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Project removed', { description: 'alpha' });
  expect(toast.error).not.toHaveBeenCalled();
});

it.each([
  ['path', 'Its tasks come back and its automations start again if you add the same folder again.'],
  ['named', 'Its tasks are lost too, and its automations no longer start on their own.'],
] as const)(
  'says what a %s project loses for good, and what happens to its tasks and automations',
  async (kind, note) => {
    requestConfirm.mockResolvedValue(false);
    await remove({ ...PROJECT, kind });

    expect(requestConfirm.mock.lastCall?.[0]).toMatchObject({
      title: 'Remove this project?',
      name: 'alpha',
      body: `Its sessions are stopped and deleted, along with its artifact drafts, its own bots and its instructions. Files on disk stay. You can’t undo this. ${note}`,
    });
  },
);

it('says that what a shared project keeps in Mainframe Cloud stays', async () => {
  requestConfirm.mockResolvedValue(false);
  await remove({ ...PROJECT, cloud: 'c1' });

  expect(requestConfirm.mock.lastCall?.[0].body).toMatch(/ What it shares through Mainframe Cloud stays\.$/);
});

it.each([
  ['local', 'This Mac', 'this Mac'],
  ['studio', 'Studio', 'Studio'],
])('names the computer whose copy goes when there are several (%s)', async (id, label, named) => {
  requestConfirm.mockImplementation(answer(true));
  const before = getActiveDaemon();
  setActiveDaemon({ ...before, id, label });
  const places = ['local', 'studio'].map((workerId) => ({ workerId, projectId: 'p1', online: true }));
  await remove({ ...PROJECT, places });
  setActiveDaemon(before);

  const { title, body } = requestConfirm.mock.lastCall![0];
  expect(title).toBe(`Remove this project from ${named}?`);
  expect(body).toMatch(/ Its copies on other computers stay\.$/);
  expect(toast.success).toHaveBeenCalledExactlyOnceWith(`Project removed from ${named}`, {
    description: 'alpha. Its copies on other computers stay.',
  });
});

it.each([
  ['the user cancels', false],
  ['the daemon refuses', true],
])('keeps everything when %s', async (_why, confirmed) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  requestConfirm.mockImplementation(answer(confirmed));
  if (confirmed) removeProject.mockRejectedValueOnce(new Error('database is locked'));
  const before = kept();
  await remove();

  expect(requestConfirm).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      title: 'Remove this project?',
      name: 'alpha',
      destructive: true,
      testid: 'sessions-remove-project-dialog',
    }),
  );
  expect(removeProject).toHaveBeenCalledTimes(confirmed ? 1 : 0);
  expect(removeFromList).not.toHaveBeenCalled();
  expect(kept()).toEqual(before);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

it('drops what waited in a project whose removal ends on a worker already left, and leaves the next list alone', async () => {
  const before = getActiveDaemon();
  requestConfirm.mockImplementationOnce(async (question: { action: () => Promise<unknown> }) => {
    const running = question.action();
    setActiveDaemon({ ...before, id: 'studio' });
    await running;
    return false;
  });
  await remove();
  setActiveDaemon(before);
  expect(kept().unsent).toEqual(['elsewhere', 'elsewhere']);
  expect(removeFromList).not.toHaveBeenCalled();
});

it('cancels deletion if the project worker changed accounts during confirmation', async () => {
  const { useCloudAccount } = await import('@/features/cloud/account');
  const original = useCloudAccount.getState().account;
  const before = getActiveDaemon();
  const signIn = (id: string) => useCloudAccount.setState({ account: { profile: { id } } as never });
  try {
    signIn('a');
    setActiveDaemon({ ...before, id: 'workspace:shared' });
    requestConfirm.mockImplementationOnce(async () => {
      signIn('b');
      return true;
    });
    const waiting = kept();
    await remove();
    expect(removeProject).not.toHaveBeenCalled();
    expect(kept()).toEqual(waiting);
  } finally {
    useCloudAccount.setState({ account: original });
    setActiveDaemon(before);
  }
});
