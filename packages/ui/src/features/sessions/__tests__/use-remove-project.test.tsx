import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { useSidebarPrefs } from '@/store/sidebar-prefs';

const { removeProject, requestConfirm, toast } = vi.hoisted(() => ({
  removeProject: vi.fn(),
  requestConfirm: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/api/projects', () => ({ removeProject }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm }));
vi.mock('../runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { holdUnsent, useUnsentMessages } from '@/features/chat/composer/unsent/unsent-store';
import { useRemoveProject } from '../use-remove-project';

const PROJECT: Project = { id: 'p1', name: 'alpha', path: '/alpha', createdAt: '', lastOpenedAt: '' };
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
  held: Object.keys(useHeldQueue.getState().byChat).sort(),
  unsent: useUnsentMessages.getState().entries.map((entry) => entry.threadId),
});

beforeEach(() => {
  vi.resetAllMocks();
  const both = ['p1', 'p2'];
  useSidebarPrefs.setState({ folded: { p1: false, p2: true }, pinnedProjects: both, hiddenProjects: both });
  useHeldQueue.setState({ byChat: {} });
  for (const [chatId, projectId] of [
    ['opened', 'p1'],
    ['never-opened', 'p1'],
    ['elsewhere', 'p2'],
  ] as const) {
    const message = { messageId: `m-${chatId}`, chatId, uuid: 'u', content: 'held', timestamp: '2026-11-25T10:00:00Z' };
    useHeldQueue.getState().hold(chatId, message, { projectId });
  }
  useUnsentMessages.setState({ entries: [] });
  const draft = { text: 'x', items: [], attachments: [], references: {} };
  for (const threadId of ['opened', 'elsewhere']) holdUnsent({ threadId, draft, sent: [] });
});

it('removes a project with its sidebar choices and everything waiting in its chats, and nothing of another', async () => {
  requestConfirm.mockResolvedValue(true);
  await remove();

  expect(removeProject).toHaveBeenCalledExactlyOnceWith(31415, 'p1');
  expect(removeFromList).toHaveBeenCalledExactlyOnceWith('p1');
  expect(kept()).toEqual({ sidebar: [['p2'], ['p2'], ['p2']], held: ['elsewhere'], unsent: ['elsewhere'] });
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('Project removed', { description: 'alpha' });
  expect(toast.error).not.toHaveBeenCalled();
});

it.each([
  ['path', 'Its tasks come back and its automations start again if you add the same folder again.'],
  ['named', 'Its tasks are lost too, and its automations no longer start on their own.'],
] as const)('says what happens to the tasks and automations of a %s project', async (kind, note) => {
  requestConfirm.mockResolvedValue(false);
  await remove({ ...PROJECT, kind });

  expect(requestConfirm.mock.lastCall?.[0].body).toContain(note);
});

it.each([
  ['the user cancels', false],
  ['the daemon refuses', true],
])('keeps everything when %s', async (_why, confirmed) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  requestConfirm.mockResolvedValue(confirmed);
  if (confirmed) removeProject.mockRejectedValueOnce(new Error('database is locked'));
  const before = kept();
  await remove();

  expect(requestConfirm).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      title: 'Remove "alpha"?',
      destructive: true,
      testid: 'sessions-remove-project-dialog',
    }),
  );
  expect(removeProject).toHaveBeenCalledTimes(confirmed ? 1 : 0);
  expect(removeFromList).not.toHaveBeenCalled();
  expect(kept()).toEqual(before);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error.mock.calls).toEqual(
    confirmed ? [['Failed to remove project', { description: 'database is locked' }]] : [],
  );
});
