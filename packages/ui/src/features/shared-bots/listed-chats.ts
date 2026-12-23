/**
 * What the shared bots' workers last listed, by local project, for the places that show it
 * beside the project's chats: the bots list, Home and the column's own row.
 */
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { openDirectConversation, openSharedSession } from './api';
import type { BotListIssue, BotSessionEntry } from './use-bot-sessions';

interface Listed {
  readonly issues: readonly BotListIssue[];
  /** The person's own conversations. */
  readonly own: readonly BotSessionEntry[];
}

/** A conversation this person started that waits for their answer. */
export interface WaitingBotChat {
  localId: string;
  entry: BotSessionEntry;
}

const useListed = create<Record<string, Listed>>(() => ({}));

export function usePublishListed(localId: string, listed: Listed): void {
  useEffect(() => useListed.setState({ [localId]: listed }), [localId, listed]);
  useEffect(() => () => useListed.setState({ [localId]: { issues: [], own: [] } }), [localId]);
}

export const useBotIssue = (localId: string, botId: string) =>
  useListed((s) => s[localId]?.issues.find((issue) => issue.bot.id === botId)?.status);

const isAsking = (entry: BotSessionEntry) => entry.waiting === true && !entry.offline;

/** An unreachable worker can't take an answer, so what waits there is left out. */
export function useWaitingBotChats(): WaitingBotChat[] {
  const listed = useListed();
  return useMemo(
    () =>
      Object.entries(listed).flatMap(([localId, { own }]) => own.filter(isAsking).map((entry) => ({ localId, entry }))),
    [listed],
  );
}

export const useBotWaits = (localId: string, botId: string) =>
  useListed((s) => s[localId]?.own.some((entry) => entry.bot.id === botId && isAsking(entry)) ?? false);

/** The person's own conversation with a bot, once the bot's worker listed it. */
export const useDirectChatId = (localId?: string, botId?: string) =>
  useListed((s) => s[localId ?? '']?.own.find((e) => e.bot.id === botId && e.kind === 'direct')?.id);

/** The person's own direct conversation goes by the bot's name, like a private bot's. */
export const botChatTitle = ({ kind, title, bot }: BotSessionEntry, own: boolean) =>
  (own && kind === 'direct' ? undefined : title) || bot.name;

/** A direct conversation opens from its bot, while there is one to talk to. */
export function openBotChat(localId: string, entry: BotSessionEntry, own: boolean): void {
  if (own && entry.kind === 'direct' && !entry.bot.removedAt) openDirectConversation(localId, entry.bot.id);
  else openSharedSession(localId, entry.bot.id, entry.id);
}
