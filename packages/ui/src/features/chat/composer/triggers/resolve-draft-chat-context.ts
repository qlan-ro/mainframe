/**
 * resolveDraftChatContext — draft-aware project/adapter/chat resolution for the
 * composer's `/` skills, `@` agents and `@` file pickers.
 *
 * These pickers need a project (and, for skills/agents, an adapter). On a live
 * chat that comes from the controller's `chatConfig`. But before the first send a
 * `__LOCALID_*` thread has NO daemon chat yet, so `chatConfig` is null and the
 * pickers would come up empty — even though the draft already knows the project
 * (seeded by the picker / auto-config, the same source the tuning toolbar reads
 * via `synthesizeDraftChat`). Fall back to the draft so they populate immediately.
 *
 * Pure so both `SkillsProvider` and `ComposerTriggers` share one seam and it is
 * unit-tested without rendering the native trigger popovers.
 */
import { pickedFolder } from '@qlan-ro/mainframe-client-core/sessions/draft-config';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';

/** Minimal chat-config shape the composer context needs. */
interface ChatConfigLike {
  adapterId?: string | null;
  projectId?: string | null;
  worktreePath?: string;
  boundProjectPath?: string;
}

export interface DraftChatContext {
  /** Project for skills/agents/file lookups — the live chat's, else the draft's. */
  projectId: string | null;
  /** Adapter for skills/agents — the live chat's, else the draft's. */
  adapterId: string | null;
  /** The worktree or linked folder it works in; undefined for the project's first folder. */
  folder: string | undefined;
  /** Daemon chat id for the file APIs; null for a not-yet-created draft, whose `folder` they take instead. */
  fileChatId: string | null;
  /** True for a `__LOCALID_*` thread with no daemon chat yet. */
  isLocalDraft: boolean;
}

export function resolveDraftChatContext(
  chatId: string | null,
  chatConfig: ChatConfigLike | null,
  draft: DraftCfg | undefined,
): DraftChatContext {
  const isLocalDraft = chatId != null && chatId.startsWith('__LOCALID_') && chatConfig == null;
  const projectId = chatConfig?.projectId ?? (isLocalDraft ? (draft?.projectId ?? null) : null);
  const adapterId = chatConfig?.adapterId ?? (isLocalDraft ? (draft?.adapterId ?? null) : null);
  const folder = pickedFolder(chatConfig ?? (isLocalDraft && draft ? draft : {}));
  // A __LOCALID_* placeholder is not a real daemon chat id: the folder speaks for a draft.
  const fileChatId = isLocalDraft ? null : chatId;
  return { projectId, adapterId, folder, fileChatId, isLocalDraft };
}
