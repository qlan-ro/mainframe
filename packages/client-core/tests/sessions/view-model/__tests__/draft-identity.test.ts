import { expect, it } from 'vitest';
import type { SessionCustom } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import type { DraftCfg } from '@qlan-ro/mainframe-client-core/sessions/draft-config';
import {
  bridgeScopeGap,
  resolveActiveScope,
  type ActiveScope,
  type ScopeCache,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/draft-identity';
import { item } from './fork-lineage-fixtures';

const LIVE = { projectId: 'proj-live', adapterId: 'claude' };
const DRAFT = { projectId: 'proj-draft', adapterId: 'codex' };
const live = (worktree?: Pick<SessionCustom, 'branchName' | 'worktreePath'>) =>
  item('live', { ...LIVE, ...worktree }).custom;

it.each<[string, SessionCustom | undefined, DraftCfg | undefined, ActiveScope]>([
  [
    'a live chat in a worktree',
    live({ branchName: 'main', worktreePath: '/wt/live' }),
    DRAFT,
    { ...LIVE, branchName: 'main', worktreePath: '/wt/live', isWorktree: true },
  ],
  [
    'a live chat, with nothing mixed in from the draft',
    live(),
    { ...DRAFT, branchName: 'feat/x', worktreePath: '/wt/draft' },
    { ...LIVE, isWorktree: false },
  ],
  ['a draft', undefined, DRAFT, { ...DRAFT, isWorktree: false }],
  [
    'a draft attached to a worktree',
    undefined,
    { ...DRAFT, worktreePath: '/wt/feat', branchName: 'feat/y' },
    { ...DRAFT, worktreePath: '/wt/feat', branchName: 'feat/y', isWorktree: true },
  ],
  // The directory does not exist until the first send: only the chosen branch shows.
  [
    'a draft with a worktree to create',
    undefined,
    { ...DRAFT, pendingWorktree: { baseBranch: 'main', branchName: 'feat/pending' } },
    { ...DRAFT, branchName: 'feat/pending', isWorktree: true },
  ],
  ['a "No project" draft', undefined, { ...DRAFT, projectId: null }, { adapterId: 'codex', isWorktree: false }],
  ['neither', undefined, undefined, { isWorktree: false }],
])('the active scope comes from %s', (_name, custom, draft, expected) => {
  expect(resolveActiveScope(custom, draft)).toEqual(expected);
});

const NONE: ActiveScope = {};
const HELD: ScopeCache = { itemId: 'slot', scope: LIVE };
const FRESH: ScopeCache = { itemId: 'slot', scope: DRAFT };

it.each<[string, ScopeCache | null, string | null, ActiveScope, boolean | undefined, ActiveScope, ScopeCache | null]>([
  ['a resolved scope is used and cached', null, 'slot', LIVE, undefined, LIVE, HELD],
  ['a newly resolved scope replaces the cached one', HELD, 'slot', DRAFT, undefined, DRAFT, FRESH],
  ['the cached scope bridges the gap of its own item', HELD, 'slot', NONE, undefined, LIVE, HELD],
  ['another item never inherits the cached scope', HELD, 'other', NONE, undefined, NONE, null],
  ['no active item has no scope', HELD, null, NONE, undefined, NONE, null],
  ['a discarded slot is not served the cached scope', HELD, 'slot', NONE, true, NONE, null],
  ['a discarded slot still resolves a fresh scope', null, 'slot', DRAFT, true, DRAFT, FRESH],
])('%s', (_name, cache, itemId, raw, discarded, scope, next) => {
  const bridged = bridgeScopeGap(cache, itemId, raw, discarded);
  expect(bridged.scope).toBe(scope);
  expect(bridged.cache).toEqual(next);
});
