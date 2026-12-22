import { useEffect } from 'react';
import { create } from 'zustand';
import type { BotListIssue } from './use-bot-sessions';

const useIssues = create<Record<string, readonly BotListIssue[]>>(() => ({}));

/** Keeps a project's unreachable bots for the bots list. */
export function useBotIssues(localId: string, issues: readonly BotListIssue[]): void {
  useEffect(() => useIssues.setState({ [localId]: issues }), [localId, issues]);
  useEffect(() => () => useIssues.setState({ [localId]: [] }), [localId]);
}

export const useBotIssue = (localId: string, botId: string) =>
  useIssues((s) => s[localId]?.find((issue) => issue.bot.id === botId)?.status);
