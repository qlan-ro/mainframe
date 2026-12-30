/**
 * Native-side ACP sessions on the paired server: a short-lived facade client
 * per action, `session/new` for a new chat, and the state-only
 * `session/resume` that makes a chat active on a fresh connection before
 * `session/prompt`. The REST `getChat` after `session/new` is a bridge: the
 * reply carries only the session id and its home, the list needs the record.
 */
import { AcpFacadeClient, acpSocketUrl, type ClientSocket } from '@qlan-ro/mainframe-client-core';
import { newSessionRequest, sessionCwd } from '@qlan-ro/mainframe-client-core/sessions/session-cwd';
import { readConfigOptions } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import type { Chat, SessionConfigOption } from '@qlan-ro/mainframe-types';
import { useProjectsStore } from '../store/projects';
import { ApiRequestError, getChat, getProjects } from './api';
import { getActiveBaseUrl, getToken } from './auth';

/** `onClose` hears each socket end, also one the client closed. */
export function facadeClient(url: string, onClose?: () => void): AcpFacadeClient {
  return new AcpFacadeClient(
    {
      url: () => url,
      createSocket: (address) => {
        const socket = new WebSocket(address);
        if (onClose) socket.addEventListener('close', onClose);
        return socket as unknown as ClientSocket;
      },
      clientInfo: { name: 'mainframe-mobile', version: '1' },
    },
    {
      schedule(callback, delay) {
        const timer = setTimeout(callback, delay);
        return () => clearTimeout(timer);
      },
      socketErrorMessage: () => 'Could not connect to the paired worker',
      decodeBase64: (data) => Uint8Array.from(atob(data), (character) => character.charCodeAt(0)),
      warn: (message) => console.warn(message),
      reportListenerFailure: (message) => console.warn(message),
    },
  );
}

/** A negotiated client for `adapterId` on the paired server. The caller disconnects it. */
export async function connectFacade(
  serverId: string,
  adapterId: string,
  assertActiveServer: () => void,
): Promise<AcpFacadeClient> {
  const base = await getActiveBaseUrl();
  assertActiveServer();
  if (!base) throw new Error('Pairing required');
  const token = await getToken(serverId);
  assertActiveServer();
  const client = facadeClient(acpSocketUrl(base, adapterId, token));
  try {
    await client.ensureConnected();
    assertActiveServer();
    return client;
  } catch (error) {
    client.disconnect();
    throw error;
  }
}

async function projectPath(projectId: string, assertActiveServer: () => void): Promise<string | undefined> {
  const listed = useProjectsStore.getState().projects.find((project) => project.id === projectId);
  if (listed) return listed.path;
  const projects = await getProjects();
  assertActiveServer();
  return projects.find((project) => project.id === projectId)?.path;
}

export async function createSession(
  serverId: string,
  projectId: string,
  adapterId: string,
  assertActiveServer: () => void,
  boundProjectPath?: string,
): Promise<Chat> {
  const path = boundProjectPath ? undefined : await projectPath(projectId, assertActiveServer);
  const client = await connectFacade(serverId, adapterId, assertActiveServer);
  try {
    const request = newSessionRequest(
      { projectId, ...(boundProjectPath ? { boundProjectPath } : {}) },
      { projectPath: path, scratchRoot: undefined },
    );
    const { sessionId } = await client.newSession(request);
    assertActiveServer();
    return await getChat(sessionId, assertActiveServer);
  } finally {
    client.disconnect();
  }
}

/** The session as the worker has it now, or nothing once it was deleted there. */
export async function findSession(chatId: string, assertActiveServer: () => void): Promise<Chat | undefined> {
  try {
    return await getChat(chatId, assertActiveServer);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return undefined;
    throw error;
  }
}

/** Where `chat` runs on the connected server. */
export async function chatDirectory(chat: Chat, assertActiveServer: () => void): Promise<string> {
  const path =
    chat.noProject || chat.worktreePath || chat.boundProjectPath
      ? undefined
      : await projectPath(chat.projectId, assertActiveServer);
  const cwd = sessionCwd(chat, path);
  if (cwd === null) throw new Error('The session has no known working directory');
  return cwd;
}

/** Makes `chat` active on this connection without a replay, so the daemon accepts its requests; returns its settings. */
export async function activateSession(
  client: AcpFacadeClient,
  chat: Chat,
  assertActiveServer: () => void,
): Promise<SessionConfigOption[]> {
  const cwd = await chatDirectory(chat, assertActiveServer);
  const reply = await client.resume({ sessionId: chat.id, cwd });
  assertActiveServer();
  return readConfigOptions(reply.configOptions);
}
