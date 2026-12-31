'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { UploadAttachmentItem } from '@/lib/api/attachments';
import type { BotFace, ConsultDraft, ConsultDraftChoice, FileReference } from '@qlan-ro/mainframe-types';

export interface BotMention {
  id: string;
  name: string;
  shared: boolean;
  face?: BotFace;
  /** The worker shown in the picker and shared audience notice. */
  worker?: string;
  /** Where a private bot on this worker belongs. */
  projectId?: string;
  /** Replaces the picker's default audience line. */
  description?: string;
  /** Its own conversation, which the picker then doesn't offer again as a session. */
  conversation?: string;
}

/** A consult kept unsent, with the reason the person can act on. */
export class ConsultRefused extends Error {
  override name = 'ConsultRefused';
}

/** The worker and project the directory's bots belong to. */
export interface BotScope {
  workerId: string;
  projectId: string;
}

export interface BotMentionProviderProps {
  bots: readonly BotMention[];
  scope: BotScope;
  onSharedConsult?: (botId: string, question: string) => Promise<void>;
  onConsult: (
    botId: string,
    question: string,
    draft?: ConsultDraft,
    file?: FileReference,
    attachments?: UploadAttachmentItem[],
  ) => Promise<void>;
  /** Whether `onConsult` takes what else the message box holds to a private bot on this worker. */
  takesContent?: boolean;
  /** Whether a file or a quote may go without words, as in a message to a session. */
  textOptional?: boolean;
  loadDrafts?: () => Promise<ConsultDraftChoice[]>;
  /** Shown under a single private mention, before Send. */
  choice?: ReactNode;
  /** Said under a mention, before Send: what the bot and this session's agent each see. */
  note?: (bot: BotMention) => ReactNode;
  /** The session a chosen draft is for: another one never sends it. */
  threadId?: string;
  /** No bots to mention here, so the composer stays as it is. */
  off?: boolean;
  sending?: string;
  cancelReview?: () => void;
  /** The message box was emptied: what is written next is another message, also in the same words. */
  onEmptied?: () => void;
  children: ReactNode;
}

type Selection = { key: string; choice: ConsultDraftChoice };
type Chosen = { threadId?: string; selection?: Selection };
type BotMentions = Omit<BotMentionProviderProps, 'children' | 'off' | 'threadId'> & {
  selection?: Selection;
  select: (selection?: Selection) => void;
};
const BotMentionContext = createContext<BotMentions | null>(null);

export function BotMentionProvider({ children, off, threadId, ...props }: BotMentionProviderProps) {
  const [chosen, choose] = useState<Chosen>({});
  const selection = chosen.threadId === threadId ? chosen.selection : undefined;
  const select = (next?: Selection) => choose({ threadId, selection: next });
  return <BotMentionContext value={off ? null : { ...props, selection, select }}>{children}</BotMentionContext>;
}

export function useBotMentions() {
  return useContext(BotMentionContext);
}
