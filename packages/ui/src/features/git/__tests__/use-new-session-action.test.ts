// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDraftConfigStore, setDraftConfig } from '@/features/sessions/runtime/draft-config';

interface FakeItem {
  id: string;
  remoteId?: string;
  status: string;
  custom?: Record<string, unknown>;
}
let threadItems: FakeItem[] = [];
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: object) => unknown) =>
    select({ threadListItem: threadItems[0], threads: { threadItems } }),
}));
const createSession = vi.fn(async () => {});
const useWorktreeSession = vi.fn((..._args: unknown[]) => createSession);
vi.mock('../use-worktree-session', () => ({
  useWorktreeSession: (...args: unknown[]) => useWorktreeSession(...args),
}));

import { useNewSessionAction } from '../use-new-session-action';

const LOCAL = '__LOCALID_1';
const custom = { projectId: 'proj-a', adapterId: 'codex' };

afterEach(() => useDraftConfigStore.setState({ drafts: new Map() }));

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
])('starts a worktree session on %s, and closes the menu', (_source, items, draft, adapter) => {
  threadItems = items;
  if (draft) setDraftConfig(LOCAL, { projectId: 'proj-a', adapterId: draft });
  const onDone = vi.fn();
  const { result } = renderHook(() => useNewSessionAction(31415, 'proj-a', onDone));
  result.current('wt-dir', 'feat/x');
  expect(useWorktreeSession).toHaveBeenLastCalledWith(31415, 'proj-a', adapter);
  expect(createSession).toHaveBeenLastCalledWith('wt-dir', 'feat/x');
  expect(onDone).toHaveBeenCalledTimes(1);
});
