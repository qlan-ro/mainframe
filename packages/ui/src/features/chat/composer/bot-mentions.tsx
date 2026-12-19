'use client';

import { createContext, useContext, type ReactNode } from 'react';

export interface BotMention {
  id: string;
  name: string;
  shared: boolean;
}

export interface BotMentionProviderProps {
  bots: readonly BotMention[];
  onConsult: (botId: string, question: string) => Promise<void>;
  children: ReactNode;
}

type BotMentions = Omit<BotMentionProviderProps, 'children'>;
const BotMentionContext = createContext<BotMentions | null>(null);

export function BotMentionProvider({ bots, onConsult, children }: BotMentionProviderProps) {
  return <BotMentionContext value={{ bots, onConsult }}>{children}</BotMentionContext>;
}

export function useBotMentions() {
  return useContext(BotMentionContext);
}
