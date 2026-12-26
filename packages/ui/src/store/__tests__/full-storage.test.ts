// @vitest-environment jsdom
/** With no room left in localStorage, a change to a saved store still happens and nothing throws. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { recordCoordinatorFork, useCoordinatorForkIndex } from '@/features/chat/messages/coordinator-fork-index';
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { rememberConsults, useConsultChats } from '@/features/projects/consults/consult-chats';
import { recordAnchor, useExchangeAnchors } from '@/features/projects/consults/exchange-anchors';
import { useRequestToastPreferences } from '@/features/request-toasts/request-toast-preferences';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { useVoicePrefs } from '@/features/voice/voice-prefs';
import { useFileTreeMemory } from '../file-tree-memory';
import { useLastSessionStore } from '../last-session';
import { useModelFavourites } from '../model-favourites';
import { useRecentDirectories } from '../recent-directories';
import { useSidebarPrefs } from '../sidebar-prefs';
import { useTutorialStore } from '../tutorial';
import { useUiPrefs } from '../ui-prefs';
import { useWorkspaceFilesPanel } from '../workspace-files-panel';

const hold = (messageId: string) =>
  useHeldQueue
    .getState()
    .hold('c1', { messageId, chatId: 'c1', uuid: 'u', content: 'held', timestamp: '2026-11-24T10:00:01Z' });

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
});
afterEach(() => void vi.restoreAllMocks());

it.each<[name: string, change: () => void, read: () => unknown, expected: unknown]>([
  [
    'the last session',
    () => useLastSessionStore.getState().setLastSessionId('c1'),
    () => useLastSessionStore.getState().lastSessionId,
    'c1',
  ],
  [
    'projects that several workers have',
    () => useSidebarPrefs.getState().joinProjects([['a', 'b']]),
    () => useSidebarPrefs.getState().families,
    { a: ['a', 'b'], b: ['a', 'b'] },
  ],
  ['the sidebar', () => useUiPrefs.getState().toggleSidebar(), () => useUiPrefs.getState().sidebarVisible, false],
  [
    'the files panel',
    () => useWorkspaceFilesPanel.getState().setOpen(true),
    () => Object.values(useWorkspaceFilesPanel.getState().openByScope),
    [true],
  ],
  [
    'the file tree',
    () => useFileTreeMemory.getState().update('/r', () => ({ expanded: ['src'], scrollTop: 0 })),
    () => useFileTreeMemory.getState().roots,
    [['/r', { expanded: ['src'], scrollTop: 0 }]],
  ],
  [
    'recent folders',
    () => useRecentDirectories.getState().addRecent('/r'),
    () => useRecentDirectories.getState().paths,
    ['/r'],
  ],
  [
    'favourite models',
    () => useModelFavourites.getState().toggle('m'),
    () => useModelFavourites.getState().keys,
    ['m'],
  ],
  ['the tour', () => useTutorialStore.getState().complete(), () => useTutorialStore.getState().completed, true],
  [
    'request toasts',
    () => useRequestToastPreferences.getState().setWorktreeOffers(false),
    () => useRequestToastPreferences.getState().worktreeOffers,
    false,
  ],
  [
    'shortcuts, which are read back before each change',
    () => ['a', 'b'].forEach((id) => useKeybindingsStore.getState().setOverrides((all) => ({ ...all, [id]: null }))),
    () => useKeybindingsStore.getState().overrides,
    { a: null, b: null },
  ],
  [
    'held messages, which are read back before each change',
    () => ['m1', 'm2'].forEach(hold),
    () => useHeldQueue.getState().byChat.c1?.map((row) => row.messageId),
    ['m1', 'm2'],
  ],
  [
    'coordinator forks',
    () => recordCoordinatorFork('w', 'c', 'r', 'f'),
    () => useCoordinatorForkIndex.getState().workers,
    { w: { c: { r: ['f'] } } },
  ],
  [
    'the sessions bots answer in',
    () => rememberConsults({ workerId: 'w', projectId: 'p', chatId: 'c' }, [{ chatId: 'b' }] as never),
    () => Object.values(useConsultChats.getState().asking),
    [{ workerId: 'w', projectId: 'p', chatId: 'c' }],
  ],
  [
    'the place of bot answers',
    () => recordAnchor({ workerId: 'w', projectId: 'p', chatId: 'c' }, 'x', 'm'),
    () => Object.values(useExchangeAnchors.getState().bySession),
    [{ x: { messageId: 'm' } }],
  ],
  [
    'voice',
    () => useVoicePrefs.setState({ mode: 'toggle' } as never),
    () => useVoicePrefs.getState(),
    { mode: 'toggle' },
  ],
])('%s', (_name, change, read, expected) => {
  expect(change).not.toThrow();
  if (typeof expected === 'object') expect(read()).toMatchObject(expected as object);
  else expect(read()).toBe(expected);
  expect(console.warn).toHaveBeenCalled();
});
