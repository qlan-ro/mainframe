import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

const app = vi.hoisted(() => ({
  chat: null as object | null,
  sideChat: null as object | null,
  deleteItem: vi.fn(),
  stageDiscard: vi.fn(),
  takeDiscard: vi.fn(),
  discardSideChat: vi.fn(),
}));
vi.mock('../../runtime/chat-extras', () => ({ useChatExtras: () => app.chat && { state: { chatConfig: app.chat } } }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/lib/api/chats', () => ({
  continueChatHere: vi.fn(async () => undefined),
  recreateChatWorktree: vi.fn(async () => undefined),
  continueChatInProjectRoot: vi.fn(async () => undefined),
  archiveChat: vi.fn(async () => undefined),
  discardChat: vi.fn(async () => undefined),
}));
const readClaudeChats = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/disk', () => ({ readClaudeChats }));
vi.mock('@/features/side-chat/side-chat-scope', () => ({ useSideChatScope: () => app.sideChat }));
vi.mock('@/features/side-chat/discard-side-chat', () => ({ discardSideChat: app.discardSideChat }));
const threads = vi.hoisted(() => ({
  getState: () => ({
    mainThreadId: 'chat-9',
    threadItems: ['chat-9', 'next'].map((id) => ({ id, remoteId: id, status: 'regular', custom: { updatedAt: 1 } })),
  }),
  switchToThread: vi.fn(),
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threadListItem: { delete: app.deleteItem }, threads }),
}));
vi.mock('@/features/sessions/runtime/archive-confirm-bridge', () => ({
  stageDiscard: app.stageDiscard,
  takeDiscard: app.takeDiscard,
}));

import { useConfirmBridge } from '@/lib/confirm-bridge';
import * as api from '@/lib/api/chats';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';
import { DegradedChatCard } from '../DegradedChatCard';

beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(app, { chat: null, sideChat: null });
});

const show = (chat: Partial<Chat> | null) => {
  app.chat = chat && { id: 'chat-9', ...chat };
  return render(<DegradedChatCard />);
};
const press = (action: string) => act(async () => void fireEvent.click(screen.getByTestId(`chat-degraded-${action}`)));
const agree = () =>
  act(async () => {
    const { pending, resolve } = useConfirmBridge.getState();
    await pending?.action?.();
    resolve(true);
  });
const actions = () => screen.getAllByRole('button').map((button) => button.textContent);
const causes = () => screen.getAllByRole('alert').map((alert) => alert.querySelector('div')!.textContent);

it.each([null, {}])('shows nothing for a healthy chat (%j)', (chat) => {
  expect(show(chat).container).toBeEmptyDOMElement();
});

const WORKTREE = { worktreeMissing: true, worktreePath: '/repo/.worktrees/feat-x' };
const IN_WORKTREE = ['Recreate worktree', 'Continue in project folder', 'Archive'];
it.each<[string[], Partial<Chat>, string[], string]>([
  [
    ['Transcript deleted'],
    { transcriptMissing: true },
    ['Continue here', 'Archive'],
    'continue here with a fresh session',
  ],
  [['Worktree deleted'], WORKTREE, IN_WORKTREE, '/repo/.worktrees/feat-x'],
  [
    ['Transcript deleted', 'Worktree deleted'],
    { ...WORKTREE, transcriptMissing: true },
    IN_WORKTREE,
    'Pick a folder below',
  ],
  [['Worktree deleted'], { ...WORKTREE, directoryMissing: true }, IN_WORKTREE, '/repo/.worktrees/feat-x'],
  [
    ['Project folder missing'],
    { directoryMissing: true, missingDirectoryPath: '/gone/proj' },
    ['Archive'],
    '/gone/proj is gone. Mainframe kept this session',
  ],
])('names what is gone (%s) and offers only what can still be done', (titles, chat, expected, text) => {
  show(chat);
  expect(causes()).toEqual(titles);
  expect(actions()).toEqual(expected);
  expect(screen.getByTestId('chat-degraded-card')).toHaveTextContent(text);
});

it.each([
  ['continue', { transcriptMissing: true }, 'continueChatHere', [31415, 'chat-9']],
  ['recreate-worktree', WORKTREE, 'recreateChatWorktree', [31415, 'chat-9']],
  ['project-root', WORKTREE, 'continueChatInProjectRoot', [31415, 'chat-9']],
  [
    'delete',
    { transcriptMissing: true, worktreePath: '/repo/.worktrees/feat-x' },
    'archiveChat',
    [31415, 'chat-9', false],
  ],
] as const)('%s asks the daemon for it', async (action, chat, call, args) => {
  show(chat);
  await press(action);
  expect(api[call]).toHaveBeenCalledExactlyOnceWith(...args);
});

it('opens the next session after it archives this one', async () => {
  show({ transcriptMissing: true });
  await press('delete');
  expect(threads.switchToThread).toHaveBeenCalledExactlyOnceWith('next');
});

it.each([
  [30, 'Claude deletes a session 30 days after its last use.', true],
  [365, 'Claude deletes a session 1 year after its last use.', true],
  [36_500, 'Claude deleted this session before it was told to keep them.', false],
])(
  'says why Claude’s chat is gone at %i days, and leads to the choice while it helps',
  async (keepDays, why, leads) => {
    readClaudeChats.mockResolvedValue({ keepDays, bytes: null });
    show({ adapterId: 'claude', transcriptMissing: true });
    expect(await screen.findByText(why, { exact: false })).toHaveTextContent('you can continue here');
    expect(actions()).toEqual(['Continue here', ...(leads ? ['Keep sessions longer'] : []), 'Archive']);
    if (!leads) return;
    await press('keep-longer');
    expect(useSettingsStore.getState().activeTab).toBe('history');
    expect(useUiPrefs.getState().sidebarView).toBe('settings');
  },
);

it('shows why a worktree could not be recreated, and leaves the project folder', async () => {
  vi.mocked(api.recreateChatWorktree).mockRejectedValue(new Error('Branch "feat-x" no longer exists'));
  show(WORKTREE);
  await press('recreate-worktree');
  expect(screen.getByTestId('chat-degraded-error')).toHaveTextContent('Branch "feat-x" no longer exists');
  expect(actions()).toEqual(['Continue in project folder', 'Archive']);
});

it('discards a temporary chat through the thread list, which drops its row too (#346)', async () => {
  show({ transcriptMissing: true, temporary: true, title: 'Notes' });
  expect(actions()).toEqual(['Continue here', 'Discard']);
  await press('delete');
  expect(useConfirmBridge.getState().pending).toMatchObject({ title: 'Discard this session?', name: 'Notes' });
  expect(app.deleteItem).not.toHaveBeenCalled();
  await agree();
  expect(app.stageDiscard).toHaveBeenCalledExactlyOnceWith('chat-9');
  expect(app.deleteItem).toHaveBeenCalledOnce();
  expect(app.takeDiscard).toHaveBeenCalledExactlyOnceWith('chat-9');
  expect(api.archiveChat).not.toHaveBeenCalled();
});

it('discards a side chat itself: inside its scope the thread list item is still the parent’s (#344)', async () => {
  app.sideChat = { parentChatId: 'chat-9', sideChatId: 'side-9' };
  show({ id: 'side-9', transcriptMissing: true, temporary: true });
  expect(actions()).toEqual(['Continue here', 'Discard']);
  await press('delete');
  expect(app.discardSideChat).toHaveBeenCalledExactlyOnceWith('side-9', 'chat-9');
  expect(app.deleteItem).not.toHaveBeenCalled();
  expect(app.stageDiscard).not.toHaveBeenCalled();
  expect(api.archiveChat).not.toHaveBeenCalled();
});
