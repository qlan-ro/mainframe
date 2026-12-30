import { SwitchProviderBodySchema } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

type StoppedChatHttp = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function stoppedChats(http: StoppedChatHttp) {
  /** Send on a chat a usage limit or a restart stopped, with another provider when `adapterId` names one. */
  const continueChat = (port: number | undefined, chatId: string, adapterId?: string): Promise<void> =>
    http.requestEmpty(
      'POST',
      `${http.apiBase(port)}/api/chats/${chatId}/continue`,
      adapterId && SwitchProviderBodySchema.parse({ adapterId }),
    );

  /** Whether a chat a usage limit stopped waits for the person instead of the reset. */
  const waitForMe = (port: number | undefined, chatId: string, wait: boolean): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/wait-for-me`, { wait });

  /** An Unattended chat's open question waits for the person instead of going on by itself. */
  const waitForAnswer = (port: number | undefined, chatId: string, requestId: string): Promise<void> =>
    http.requestEmpty(
      'POST',
      `${http.apiBase(port)}/api/chats/${chatId}/questions/${encodeURIComponent(requestId)}/wait`,
    );

  /** Sends the agent another answer than the one it went on with. */
  const changeDecision = (port: number | undefined, chatId: string, id: string, answer: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/decisions/${encodeURIComponent(id)}`, {
      answer,
    });

  /** The person saw the chat. `unreadAt` is the mark this device showed: what ended later stays unread. */
  const markChatRead = (port: number | undefined, chatId: string, unreadAt: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/read`, { unreadAt });

  return { continueChat, waitForMe, waitForAnswer, changeDecision, markChatRead };
}
