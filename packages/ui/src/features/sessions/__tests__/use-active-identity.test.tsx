/** What the project-scoped surfaces see as the active session: a live chat, a draft before its first send, or a side chat. */
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

interface FakeItem {
  id: string;
  remoteId?: string;
  status: string;
  custom?: Record<string, unknown>;
}
const fake = vi.hoisted(() => ({ active: undefined as unknown, items: [] as unknown[], extras: undefined as unknown }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) =>
    select({ threadListItem: fake.active, threads: { threadItems: fake.items } }),
}));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) => select(fake.extras),
}));
vi.mock('../use-projects', () => {
  const projects = [
    { id: 'proj-a', name: 'Alpha', path: '/repos/alpha' },
    { id: 'proj-b', name: 'Beta', path: '/repos/beta' },
  ];
  return { useProjects: () => ({ projects }) };
});

import { SideChatScopeProvider } from '@/features/side-chat/side-chat-scope';
import { markDraftDiscarded, useDiscardedDraftStore } from '../new-thread/discarded-drafts';
import { setDraftConfig, useDraftConfigStore, type DraftCfg } from '../runtime/draft-config';
import { useActiveIdentity } from '../use-active-identity';

const LIVE = { projectId: 'proj-a', adapterId: 'claude', branchName: 'main', worktreeMissing: false, updatedAt: 0 };
const NOTHING = { projectName: 'Mainframe', isWorktree: false, noProject: false };
const ALPHA = {
  ...NOTHING,
  projectId: 'proj-a',
  projectName: 'Alpha',
  projectPath: '/repos/alpha',
  adapterId: 'claude',
};
const BETA = { ...NOTHING, projectId: 'proj-b', projectName: 'Beta', projectPath: '/repos/beta', adapterId: 'codex' };

/** The active item has no custom of its own: the list entry keyed by its remote id carries the fresh one. */
function openChat(custom: Record<string, unknown> = LIVE) {
  fake.active = { id: '__LOCALID_1', remoteId: 'chat-9', status: 'regular' } satisfies FakeItem;
  fake.items = [fake.active, { id: 'chat-9', remoteId: 'chat-9', status: 'regular', custom }];
}
function openDraft(config?: Partial<DraftCfg>, id = '__LOCALID_d') {
  fake.active = { id, status: 'new' } satisfies FakeItem;
  fake.items = [fake.active];
  if (config) setDraftConfig(id, { projectId: 'proj-a', adapterId: 'claude', ...config });
}
const inSideChat = ({ children }: { children: ReactNode }) => (
  <SideChatScopeProvider value={{ parentChatId: 'chat-9', sideChatId: 'side-3' }}>{children}</SideChatScopeProvider>
);

beforeEach(() => {
  useDraftConfigStore.setState({ drafts: new Map() });
  useDiscardedDraftStore.setState({ ids: new Set() });
  fake.extras = undefined;
});

it.each<[string, () => void, Record<string, unknown>, typeof inSideChat?]>([
  ['a live chat', () => openChat(), { ...ALPHA, branchName: 'main', chatId: 'chat-9' }],
  [
    'a side chat, in its parent’s project',
    () => openChat(),
    { ...ALPHA, branchName: 'main', chatId: 'side-3' },
    inSideChat,
  ],
  [
    'a live chat without a project, never the daemon’s scratch one',
    () => openChat({ ...LIVE, projectId: 'mainframe-no-project', noProject: true, branchName: undefined }),
    { ...NOTHING, noProject: true, adapterId: 'claude', chatId: 'chat-9' },
  ],
  [
    'a live chat without a project that the list does not have yet',
    () => {
      openChat();
      fake.items = [fake.active];
      fake.extras = { state: { chatConfig: { noProject: true } } };
    },
    { ...NOTHING, noProject: true, chatId: 'chat-9' },
  ],
  ['a draft', () => openDraft({ projectId: 'proj-b', adapterId: 'codex' }), { ...BETA, draftFolder: '/repos/beta' }],
  [
    'a draft in a linked folder',
    () => openDraft({ boundProjectPath: '/repos/docs' }),
    { ...ALPHA, projectPath: '/repos/docs', draftFolder: '/repos/docs' },
  ],
  [
    'a draft set to "No project"',
    () => openDraft({ projectId: null }),
    { ...NOTHING, noProject: true, adapterId: 'claude' },
  ],
  ['a draft whose project is not chosen yet', () => openDraft(), NOTHING],
  [
    'a draft in a worktree',
    () => openDraft({ worktreePath: '/wt/feat', branchName: 'feat/x' }),
    { ...ALPHA, worktreePath: '/wt/feat', draftFolder: '/wt/feat', branchName: 'feat/x', isWorktree: true },
  ],
  [
    'a draft that will create a worktree',
    () => openDraft({ pendingWorktree: { baseBranch: 'main', branchName: 'feat/pending' } }),
    { ...ALPHA, draftFolder: '/repos/alpha', branchName: 'feat/pending', isWorktree: true },
  ],
])('resolves %s', (_session, open, identity, wrapper) => {
  open();
  expect(renderHook(() => useActiveIdentity(), { wrapper }).result.current).toEqual(identity);
});

it('is the same object while no field moved', () => {
  openChat();
  const { result, rerender } = renderHook(() => useActiveIdentity());
  const first = result.current;
  openChat({ ...LIVE, updatedAt: 1 });
  rerender();
  expect(result.current).toBe(first);
});

it.each([
  ['keeps the project while the first send has used the draft up and the list has not caught up', () => {}, 'proj-b'],
  ['forgets it on another draft', () => openDraft(undefined, '__LOCALID_other'), undefined],
  ['forgets it on a draft discarded in place', () => markDraftDiscarded('__LOCALID_d'), undefined],
])('%s', (_what, then, projectId) => {
  openDraft({ projectId: 'proj-b', adapterId: 'codex' });
  const { result, rerender } = renderHook(() => useActiveIdentity());
  expect(result.current.projectId).toBe('proj-b');

  useDraftConfigStore.setState({ drafts: new Map() });
  then();
  rerender();
  expect(result.current.projectId).toBe(projectId);
  expect(result.current.projectName).toBe(projectId ? 'Beta' : 'Mainframe');
});
