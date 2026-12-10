import { expect, it } from 'vitest';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { resolveDraftChatContext } from '../resolve-draft-chat-context';

const DRAFT: DraftCfg = { projectId: 'proj-draft', adapterId: 'claude' };
const LIVE = { projectId: 'proj-real', adapterId: 'codex' };

// Before the first send only the draft knows the project, and its placeholder id must never reach the file API.
it.each<[string, Parameters<typeof resolveDraftChatContext>, [string | null, string | null, string | null, boolean]]>([
  ['a live chat, over the draft', ['chat-1', LIVE, DRAFT], ['proj-real', 'codex', 'chat-1', false]],
  ['a draft', ['__LOCALID_7', null, DRAFT], ['proj-draft', 'claude', null, true]],
  ['a draft with no config yet', ['__LOCALID_7', null, undefined], [null, null, null, true]],
  ['a chat whose config is still loading', ['chat-1', null, DRAFT], [null, null, 'chat-1', false]],
  ['no thread', [null, null, undefined], [null, null, null, false]],
])('resolves %s', (_case, args, [projectId, adapterId, fileChatId, isLocalDraft]) => {
  expect(resolveDraftChatContext(...args)).toEqual({ projectId, adapterId, fileChatId, isLocalDraft });
});
