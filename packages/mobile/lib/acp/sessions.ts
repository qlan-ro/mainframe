import { transcriptReplayClients } from './replay-clients';
/**
 * Per-chat `ChatSession` registry bound to the chat store. The chat screen
 * attaches on mount and detaches on unmount; `switchServer` disposes all.
 */
import { getAcpClient } from './clients';
import { ChatSession } from './session';
import { storeSink } from './session-store-sink';

const sessions = new Map<string, ChatSession>();
const intents = new Map<string, object>();

export function getChatSession(chatId: string): ChatSession {
  const existing = sessions.get(chatId);
  if (existing) return existing;
  const session = new ChatSession(chatId, storeSink(chatId));
  sessions.set(chatId, session);
  return session;
}

/** Connect the profile's shared client (idempotent) and attach the chat's live stream. */
export async function attachChatSession(chatId: string, profile: string): Promise<void> {
  const intent = {};
  intents.set(chatId, intent);
  const client = transcriptReplayClients.get(chatId) ?? getAcpClient(profile);
  await client.ensureConnected();
  if (intents.get(chatId) === intent) await getChatSession(chatId).attach(client);
}

/** Whether the profile's shared ACP socket is up right now (a failed attach on a down link is a reconnect case). */
export function isAcpLinkUp(profile: string): boolean {
  return getAcpClient(profile).connected;
}

export function detachChatSession(chatId: string): void {
  intents.delete(chatId);
  sessions.get(chatId)?.detach();
}

/** Server switch / chat removal: forget every session (each detaches first). */
export function disposeChatSessions(): void {
  intents.clear();
  for (const session of sessions.values()) session.dispose();
  sessions.clear();
}

export function disposeChatSession(chatId: string): void {
  intents.delete(chatId);
  sessions.get(chatId)?.dispose();
  sessions.delete(chatId);
}
