import { createContext, useContext } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { BotDecision, BotSession, ToolInput } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import type { SharedBotVoice } from '../voice/SharedBotVoice';

/** What the message box under a shared bot's transcript works on. */
export interface SharedBotChat {
  bot: SharedBot;
  session?: BotSession;
  /** Whether the reader started the session. */
  mine: boolean;
  /** Whether the reader may stop its run: they started it or own the project. */
  canStop: boolean;
  starter: string;
  /** Who else can read what is written here. */
  readers: string;
  draft: string;
  voice: SharedBotVoice;
  send: (question: string, requestId: string) => Promise<void>;
  review: (permissionId: string) => Promise<ToolInput>;
  decide: (permissionId: string, decision: BotDecision) => Promise<void>;
  stop: () => Promise<void>;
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
