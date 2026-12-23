/**
 * What the main column can show in place of the open session: a teammate's
 * session, a shared bot, or a session whose worker is offline. Only one has it,
 * the last one opened, and the session stays open behind it.
 */
import { stopFollowing, useFollowedShare } from '../../branch-view/navigation';
import { closeSharedBot, useOpenBot } from '../../shared-bots/api';
import { leaveAwaySession, useAwaySession } from './away-session';

export const shareRowKey = (shareId: string) => `share:${shareId}`;
export const workerRowKey = (workerId: string, chatId: string) => `worker:${workerId}:${chatId}`;
export const botRowKey = (botId: string, sessionId: string) => `shared:${botId}:${sessionId}`;

/** The sidebar row of what is in the column, or `undefined` while the open session is. */
export function useColumnGuest(): { row?: string } | undefined {
  const share = useFollowedShare((s) => s.followed?.share.id);
  const bot = useOpenBot((s) => s.open);
  const away = useAwaySession((s) => s.away);
  if (away) return { row: workerRowKey(away.workerId, away.chatId) };
  if (share) return { row: shareRowKey(share) };
  return bot ? { row: bot.sessionId && botRowKey(bot.botId, bot.sessionId) } : undefined;
}

export const hasColumnGuest = () =>
  useFollowedShare.getState().followed != null ||
  useOpenBot.getState().open != null ||
  useAwaySession.getState().away != null;

export function leaveColumnGuest(): void {
  if (useAwaySession.getState().away) leaveAwaySession();
  if (useFollowedShare.getState().followed) stopFollowing();
  if (useOpenBot.getState().open) closeSharedBot();
}
