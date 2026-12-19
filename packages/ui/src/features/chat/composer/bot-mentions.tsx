'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ConsultDraft, ConsultDraftChoice } from '@qlan-ro/mainframe-types';

export interface BotMention {
  id: string;
  name: string;
  shared: boolean;
}

export interface BotMentionProviderProps {
  bots: readonly BotMention[];
  onConsult: (botId: string, question: string, draft?: ConsultDraft) => Promise<void>;
  loadDrafts?: () => Promise<ConsultDraftChoice[]>;
  children: ReactNode;
}

type Selection = { key: string; choice: ConsultDraftChoice };
type BotMentions = Omit<BotMentionProviderProps, 'children'> & {
  selection?: Selection;
  select: (selection?: Selection) => void;
};
const BotMentionContext = createContext<BotMentions | null>(null);

export function BotMentionProvider({ children, ...props }: BotMentionProviderProps) {
  const [selection, select] = useState<Selection>();
  return <BotMentionContext value={{ ...props, selection, select }}>{children}</BotMentionContext>;
}

export function useBotMentions() {
  return useContext(BotMentionContext);
}
