/**
 * The absolute daemon-side directory a chat runs in, which `session/resume`
 * must name as `cwd`: its worktree, else the scratch directory its record
 * names, else its bound folder or the current project root.
 */
import {
  MAINFRAME_META_NAMESPACE,
  type Chat,
  type NewSessionMeta,
  type NewSessionRequest,
  type PermissionMode,
} from '@qlan-ro/mainframe-types';

export type ChatHome = Pick<Chat, 'noProject' | 'worktreePath' | 'scratchPath' | 'boundProjectPath'>;

export function sessionCwd(chat: ChatHome, projectPath: string | undefined): string | null {
  if (chat.worktreePath) return chat.worktreePath;
  if (chat.noProject) return chat.scratchPath ?? null;
  return chat.boundProjectPath ?? projectPath ?? null;
}

/** A chat to create: in `projectId` (its root, a linked folder, or `worktree`), or with no project when `projectId` is absent. */
export interface SessionDraft {
  taskKey?: Chat['taskKey'];
  /** Repeating a creation with the same id returns the chat it already made. */
  requestId?: string;
  projectId?: string;
  boundProjectPath?: string;
  /** Further linked folders beside `boundProjectPath`, used as they are when the session has a worktree. */
  inputFolders?: string[];
  worktree?: { path: string; branchName: string };
  model?: string;
  permissionMode?: PermissionMode;
  temporary?: boolean;
}

export interface SessionRoots {
  projectPath: string | undefined;
  scratchRoot: string | undefined;
}

function draftCwd(draft: SessionDraft, roots: SessionRoots): string {
  const cwd =
    draft.projectId === undefined
      ? roots.scratchRoot
      : (draft.worktree?.path ?? draft.boundProjectPath ?? roots.projectPath);
  if (cwd) return cwd;
  throw new Error(
    draft.projectId === undefined
      ? 'The worker has no folder for sessions without a project. Update Mainframe on it.'
      : `Unknown project ${draft.projectId}`,
  );
}

export function newSessionRequest(draft: SessionDraft, roots: SessionRoots): NewSessionRequest {
  const meta: NewSessionMeta = draft.projectId === undefined ? { noProject: true } : { projectId: draft.projectId };
  if (draft.projectId !== undefined && draft.worktree) {
    meta.worktreePath = draft.worktree.path;
    meta.branchName = draft.worktree.branchName;
    if (draft.boundProjectPath !== undefined) meta.boundProjectPath = draft.boundProjectPath;
  }
  if (draft.projectId !== undefined && draft.inputFolders?.length) meta.inputFolders = draft.inputFolders;
  if (draft.taskKey) meta.taskKey = draft.taskKey;
  if (draft.requestId) meta.requestId = draft.requestId;
  if (draft.model !== undefined) meta.model = draft.model;
  if (draft.permissionMode !== undefined) meta.permissionMode = draft.permissionMode;
  if (draft.temporary === true) meta.temporary = true;
  return { cwd: draftCwd(draft, roots), mcpServers: [], _meta: { [MAINFRAME_META_NAMESPACE]: meta } };
}
