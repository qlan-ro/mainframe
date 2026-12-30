import { expect, it } from 'vitest';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { resolveDraftChatContext } from '../resolve-draft-chat-context';

const DRAFT: DraftCfg = { projectId: 'proj-draft', adapterId: 'claude', boundProjectPath: '/docs' };
const IN_WORKTREE: DraftCfg = { ...DRAFT, worktreePath: '/wt' };
const LIVE = { projectId: 'proj-real', adapterId: 'codex', boundProjectPath: '/api' };

// Before the first send only the draft knows the project, and its placeholder id must never reach the file API.
type Expected = [string | null, string | null, string | undefined, string | null, boolean];
it.each<[string, Parameters<typeof resolveDraftChatContext>, Expected]>([
  ['a live chat, over the draft', ['chat-1', LIVE, DRAFT], ['proj-real', 'codex', '/api', 'chat-1', false]],
  ['a draft', ['__LOCALID_7', null, DRAFT], ['proj-draft', 'claude', '/docs', null, true]],
  ['a draft in a worktree', ['__LOCALID_7', null, IN_WORKTREE], ['proj-draft', 'claude', '/wt', null, true]],
  ['a draft with no config yet', ['__LOCALID_7', null, undefined], [null, null, undefined, null, true]],
  ['a chat whose config is still loading', ['chat-1', null, DRAFT], [null, null, undefined, 'chat-1', false]],
  ['no thread', [null, null, undefined], [null, null, undefined, null, false]],
])('resolves %s', (_case, args, [projectId, adapterId, folder, fileChatId, isLocalDraft]) => {
  expect(resolveDraftChatContext(...args)).toEqual({ projectId, adapterId, folder, fileChatId, isLocalDraft });
});
