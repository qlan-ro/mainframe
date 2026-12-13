/**
 * Chat sessions over the ACP facade: `session/new` creates a chat and the
 * absolute daemon-side cwd every `session/resume` names, and `session/set_title`
 * renames a chat. The REST `getChat` after `session/new` is a bridge: the reply
 * carries only the session id and its home, while the sidebar and composer read
 * the full chat record.
 */
import type { Chat } from '@qlan-ro/mainframe-types';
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

export async function createAcpSession(port: number, adapterId: string, draft: SessionDraft): Promise<Chat> {
  const client = getAcpFacadeClient(adapterId);
  await client.ensureConnected();
  const roots = {
    projectPath: draft.projectId === undefined || draft.worktree ? undefined : await projectPath(port, draft.projectId),
    scratchRoot: client.sessionCapabilities?.scratchRoot,
  };
  const { sessionId } = await client.newSession(newSessionRequest(draft, roots));
  return getChat(port, sessionId);
}

/** Renames over `session/set_title`, active on this window or not. Resolves to the title the daemon stored. */
export async function renameAcpSession(
  port: number,
  chatId: string,
  title: string,
  adapterId?: string,
): Promise<string> {
  const client = getAcpFacadeClient(adapterId ?? (await getChat(port, chatId)).adapterId);
  await client.ensureConnected();
  return client.setSessionTitle(chatId, title);
}

/** The cwd `session/resume` must name for `chat`, from its latest record and the project list. */
export async function resolveChatCwd(port: number, chat: Chat | null, client: AcpSessionClientPort): Promise<string> {
  if (!chat) throw new Error('[acp-chat] the chat record has not loaded');
  const root = chat.noProject || chat.worktreePath ? undefined : await projectPath(port, chat.projectId);
  const cwd = sessionCwd(chat, root, client.sessionCapabilities?.scratchRoot);
  if (cwd === null) throw new Error(`[acp-chat] no working directory is known for chat ${chat.id}`);
  return cwd;
}
