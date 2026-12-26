/**
 * useActiveIdentity — the active session's project name + worktree branch for the
 * shell MainToolbar. Reads the active thread-list item's freshest `custom`
 * (via activeSessionCustom) for projectId + branchName, and resolves the project
 * name from the loaded project list. Runs inside the assistant-ui runtime provider.
 *
 * Draft-aware (todo #223): a `__LOCALID_*` thread has no custom until the first
 * send creates the daemon chat, so the scope falls back to the seeded draft
 * config — project-scoped surfaces (file tree, branch chip, skills, launch
 * scope) resolve while composing. The first-send gap (draft consumed, reload
 * pending) is bridged so those surfaces don't flicker dark mid-handoff.
 *
 * Also exposes `worktreePath` and `projectPath` so callers (AppShell) can push
 * the canonical bases into `useActiveBasesStore` for the intent subscriber (F1 fix).
 *
 * `noProject` (todo #346): true for a non-project chat or a draft explicitly
 * set to "No project". `projectId` is nulled out to `undefined` in that case —
 * a real non-project chat's stored `projectId` is the daemon's hidden scratch
 * project row, which is excluded from `GET /api/projects` and 404s every
 * project-scoped route. Never re-derive this from the id: read the chat's own
 * `noProject` flag (mirrors `WorktreePopover`'s `chat.noProject` read), so a
 * caller downstream of this hook never sees the sentinel id and its existing
 * `if (!projectId) return` guards (launch, branch, working-changes) already
 * make git/launch/diff surfaces request-free for it.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useShownProjects } from './sidebar/use-shown-projects';
import { useProjects } from './use-projects';
import { activeSessionCustom } from './view-model/chat-to-thread-custom';
import { useActiveDraftConfig } from './use-active-draft-config';
import { useDiscardedDraftStore } from './new-thread/discarded-drafts';
import { resolveActiveScope, bridgeScopeGap, type ActiveScope, type ScopeCache } from './view-model/draft-identity';

export interface ActiveIdentity {
  projectName: string;
  branchName?: string;
  /** Active session's project id (for file-tree / git scoping). */
  projectId?: string;
  /** Active session's adapter id (e.g. 'claude' / 'codex') — for skills/agents scoping. */
  adapterId?: string;
  /** Active session's remote chat id (worktree-correct path resolution). */
  chatId?: string;
  /** Absolute path to the active chat's worktree (for path normalization). */
  worktreePath?: string;
  /** Absolute path to the active project root (for path normalization). */
  projectPath?: string;
  /** The folder on screen while there is no chat yet to resolve it from: send it wherever a `chatId` would go. */
  draftFolder?: string;
  /** Worktree isolation for the branch chip — true for a pending pre-send choice too. */
  isWorktree: boolean;
  /** True for a non-project chat, or a draft explicitly set to "No project" (todo #346). */
  noProject: boolean;
}

function useBridgedScope(localId: string | null, raw: ActiveScope): ActiveScope {
  // An explicitly discarded (✕) slot must not be bridged — the user may stay
  // parked on it, and the gap-bridge alone can't tell that from a first send.
  const discarded = useDiscardedDraftStore((s) => localId != null && s.ids.has(localId));
  const cacheRef = useRef<ScopeCache | null>(null);
  const bridged = bridgeScopeGap(cacheRef.current, localId, raw, discarded);
  useEffect(() => {
    cacheRef.current = bridged.cache;
  });
  return bridged.scope;
}

export function useActiveIdentity(): ActiveIdentity {
  // activeSessionCustom prefers the remoteId-keyed list entry (refreshed by every
  // threads.reload()) over the active item's own custom, which goes permanently
  // stale on __LOCALID_* threads (returned refs are store-stable, Object.is-safe).
  const custom = useAuiState((s) => activeSessionCustom(s.threadListItem, s.threads.threadItems));
  // A side chat is never in the thread list, so inside its panel the bound item
  // is still the parent's; its project/worktree scope is the parent's too.
  const sideChatId = useSideChatScope()?.sideChatId;
  const boundChatId = useAuiState((s) => s.threadListItem?.remoteId ?? undefined);
  const chatId = sideChatId ?? boundChatId;
  const localId = useAuiState((s) => s.threadListItem?.id ?? null);
  const draft = useActiveDraftConfig();
  const scope = useBridgedScope(localId, resolveActiveScope(custom, draft));

  // A real chat's `noProject` comes off its own Chat object (the daemon's
  // `chat.updated` broadcast), never re-derived from the sentinel project id.
  // A draft has no Chat yet, so "No project" is whatever the picker chose.
  // The one boolean, not the whole extras: this hook backs the app shell, which
  // must not re-render on every run-state or usage move of the active chat.
  const chatNoProject = useChatExtrasSelector((extras) => Boolean(extras?.state.chatConfig?.noProject));
  const noProject = chatId != null ? chatNoProject : draft !== undefined && draft.projectId === null;

  const projects = useShownProjects(useProjects().projects);
  const project = scope.projectId ? projects.find((p) => p.id === scope.projectId) : undefined;
  const projectName = project?.name ?? 'Mainframe';
  const projectId = noProject ? undefined : scope.projectId;
  const { branchName, adapterId, worktreePath } = scope;
  const projectPath = scope.boundProjectPath ?? project?.path;
  const draftFolder = chatId || !projectId ? undefined : (worktreePath ?? projectPath);
  const isWorktree = scope.isWorktree ?? false;
  // Field-stable: consumers pass it on and key effects off it.
  return useMemo(
    () => ({
      projectName,
      branchName,
      projectId,
      adapterId,
      chatId,
      worktreePath,
      projectPath,
      draftFolder,
      isWorktree,
      noProject,
    }),
    [
      projectName,
      branchName,
      projectId,
      adapterId,
      chatId,
      worktreePath,
      projectPath,
      draftFolder,
      isWorktree,
      noProject,
    ],
  );
}
