import { createContext, useContext } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { BotSession } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import type { SharedBotVoice } from '../voice/SharedBotVoice';
import type { RunActions } from './RunControls';

/** What the message box under a shared bot's transcript works on. */
export interface SharedBotChat extends RunActions {
  bot: SharedBot;
  session?: BotSession;
  /** Whether the reader started the session. */
  mine: boolean;
  starter: string;
  draft: string;
  voice: SharedBotVoice;
  send: (question: string, requestId: string) => Promise<void>;
  /** Opens the reader's own chat with the bot. */
  ask: () => void;
}

const Context = createContext<SharedBotChat | null>(null);
export const SharedBotChatProvider = Context.Provider;

export function useSharedBotChat(): SharedBotChat {
  const chat = useContext(Context);
  if (!chat) throw new Error('No shared bot chat around the message box');
  return chat;
}
