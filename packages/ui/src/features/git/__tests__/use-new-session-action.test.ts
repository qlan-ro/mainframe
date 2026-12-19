// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDraftConfigStore, setDraftConfig } from '@/features/sessions/runtime/draft-config';

interface FakeItem {
  id: string;
  remoteId?: string;
  status: string;
  custom?: Record<string, unknown>;
}
let threadItems: FakeItem[] = [];
const threads = { reload: vi.fn(), switchToThread: vi.fn() };
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads }),
  useAuiState: (select: (state: object) => unknown) =>
    select({ threadListItem: threadItems[0], threads: { threadItems } }),
}));
const createSession = vi.fn(async (..._args: unknown[]) => ({ id: 'new-session' }));
const worktrees = vi.fn(async (..._args: unknown[]) => [{ path: '/second/wt-dir', branch: 'feat/x' }]);
vi.mock('@/lib/daemon/acp-sessions', () => ({
  createAcpSession: (...args: unknown[]) => createSession(...args),
}));
vi.mock('@/lib/api/git', () => ({
  getProjectWorktrees: (...args: unknown[]) => worktrees(...args),
}));

import { useNewSessionAction } from '../use-new-session-action';

const LOCAL = '__LOCALID_1';
const custom = { projectId: 'proj-a', adapterId: 'codex' };

afterEach(() => {
  vi.clearAllMocks();
  useDraftConfigStore.setState({ drafts: new Map() });
});

it.each<[source: string, items: FakeItem[], draft: string | undefined, adapter: string]>([
  [
    "the live session's adapter",
    [
      { id: LOCAL, remoteId: 'chat-9', status: 'regular' },
      { id: 'chat-9', remoteId: 'chat-9', status: 'regular', custom },
    ],
    'gemini',
    'codex',
  ],
  ["the unsent draft's adapter", [{ id: LOCAL, status: 'new' }], 'gemini', 'gemini'],
  ['Claude by default', [], undefined, 'claude'],
])('starts a worktree session on %s, and closes the menu', async (_source, items, draft, adapter) => {
  threadItems = items;
  if (draft) setDraftConfig(LOCAL, { projectId: 'proj-a', adapterId: draft });
  const onDone = vi.fn();
  const scope = draft ? { folder: '/second' } : undefined;
  const { result } = renderHook(() => useNewSessionAction(31415, 'proj-a', onDone, scope));
  result.current('wt-dir', 'feat/x');
  expect(onDone).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(threads.switchToThread).toHaveBeenCalledWith('new-session'));
  expect(worktrees).toHaveBeenCalledWith(31415, 'proj-a', ...(scope ? [scope] : []));
  expect(createSession).toHaveBeenCalledWith(31415, adapter, {
    projectId: 'proj-a',
    worktree: { path: '/second/wt-dir', branchName: 'feat/x' },
  });
});
