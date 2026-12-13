/**
 * The absolute daemon-side directory a chat runs in, which `session/new` and
 * `session/resume` must name as `cwd`: its worktree, else its own directory
 * below the advertised scratch root, else its project's root.
 */
import {
  MAINFRAME_META_NAMESPACE,
  type Chat,
  type NewSessionMeta,
  type NewSessionRequest,
  type PermissionMode,
} from '@qlan-ro/mainframe-types';

export type ChatHome = Pick<Chat, 'id' | 'noProject' | 'worktreePath'>;

export function sessionCwd(chat: ChatHome, projectPath: string | undefined, scratchRoot: string | undefined) {
  if (chat.worktreePath) return chat.worktreePath;
  if (chat.noProject) return scratchRoot ? `${scratchRoot}/${chat.id}` : null;
  return projectPath ?? null;
}

/** A chat to create: in `projectId` (its root, or `worktree`), or with no project when `projectId` is absent. */
export interface SessionDraft {
  projectId?: string;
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
  const cwd = draft.projectId === undefined ? roots.scratchRoot : (draft.worktree?.path ?? roots.projectPath);
  if (cwd) return cwd;
  throw new Error(
    draft.projectId === undefined
      ? 'The daemon did not advertise a scratch root'
      : `Unknown project ${draft.projectId}`,
  );
}

export function newSessionRequest(draft: SessionDraft, roots: SessionRoots): NewSessionRequest {
  const meta: NewSessionMeta = draft.projectId === undefined ? { noProject: true } : { projectId: draft.projectId };
  if (draft.projectId !== undefined && draft.worktree) {
    meta.worktreePath = draft.worktree.path;
    meta.branchName = draft.worktree.branchName;
  }
  if (draft.model !== undefined) meta.model = draft.model;
  if (draft.permissionMode !== undefined) meta.permissionMode = draft.permissionMode;
  if (draft.temporary === true) meta.temporary = true;
  return { cwd: draftCwd(draft, roots), mcpServers: [], _meta: { [MAINFRAME_META_NAMESPACE]: meta } };
}
