/**
 * Chat sessions over the ACP facade: `session/new` creates a chat and the
 * absolute daemon-side cwd every `session/resume` names. The REST `getChat`
 * after `session/new` is a bridge: the reply carries only the session id, its
 * home and settings, while the sidebar and composer read the full chat record.
 */
import type { Chat, NewSessionResponse } from '@qlan-ro/mainframe-types';
import type { AcpSessionClientPort } from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';
import { newSessionRequest, sessionCwd, type SessionDraft } from '@qlan-ro/mainframe-client-core/sessions/session-cwd';
import { reloadProjects, useProjectsStore } from '../../store/projects';
import { getChat } from '../api/chats';
import { getAcpFacadeClient } from './acp-clients';

function listedPath(projectId: string): string | undefined {
  return useProjectsStore.getState().projects.find((project) => project.id === projectId)?.path;
}

async function projectPath(port: number, projectId: string): Promise<string | undefined> {
  if (listedPath(projectId) === undefined) await reloadProjects(port);
  return listedPath(projectId);
}

export async function createAcpSession(
  port: number,
  adapterId: string,
  draft: SessionDraft,
  onSetup?: (reply: NewSessionResponse) => void,
): Promise<Chat> {
  const client = getAcpFacadeClient(adapterId);
  await client.ensureConnected();
  const roots = {
    projectPath: draft.projectId === undefined || draft.worktree ? undefined : await projectPath(port, draft.projectId),
    scratchRoot: client.sessionCapabilities?.scratchRoot,
  };
  const reply = await client.newSession(newSessionRequest(draft, roots));
  onSetup?.(reply);
  return getChat(port, reply.sessionId);
}

/** The cwd `session/resume` must name for `chat`, from its latest record and the project list. */
export async function resolveChatCwd(port: number, chat: Chat | null, client: AcpSessionClientPort): Promise<string> {
  if (!chat) throw new Error('[acp-chat] the chat record has not loaded');
  const root = chat.noProject || chat.worktreePath ? undefined : await projectPath(port, chat.projectId);
  const cwd = sessionCwd(chat, root, client.sessionCapabilities?.scratchRoot);
  if (cwd === null) throw new Error(`[acp-chat] no working directory is known for chat ${chat.id}`);
  return cwd;
}
