/**
 * What the main column can show in place of the open session: a teammate's
 * session or a shared bot. Only one has it, the last one opened, and the
 * session stays open behind it.
 */
import { useEffect, useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useUiPrefs } from '@/store/ui-prefs';
import { stopFollowing, useFollowedShare } from '../../branch-view/navigation';
import { closeSharedBot, useOpenBot } from '../../shared-bots/api';

export const shareRowKey = (shareId: string) => `share:${shareId}`;
export const botRowKey = (botId: string, sessionId: string) => `shared:${botId}:${sessionId}`;

/** The sidebar row of what is in the column, or `undefined` while the open session is. */
export function useColumnGuest(): { row?: string } | undefined {
  const share = useFollowedShare((s) => s.followed?.share.id);
  const bot = useOpenBot((s) => s.open);
  if (share) return { row: shareRowKey(share) };
  return bot ? { row: bot.sessionId && botRowKey(bot.botId, bot.sessionId) } : undefined;
}

export const hasColumnGuest = () => useFollowedShare.getState().followed != null || useOpenBot.getState().open != null;

export function leaveColumnGuest(): void {
  if (useFollowedShare.getState().followed) stopFollowing();
  if (useOpenBot.getState().open) closeSharedBot();
}

function showChats(): void {
  const { sidebarView, setSidebarView } = useUiPrefs.getState();
  if (sidebarView !== 'chats') setSidebarView('chats');
}

/** Runs once in the shell: keeps it to one guest, and ends its visit when another session or worker opens. */
export function useColumnGuests(): void {
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const behind = useRef(mainThreadId);
  useEffect(() => {
    if (behind.current === mainThreadId) return;
    behind.current = mainThreadId;
    leaveColumnGuest();
  }, [mainThreadId]);
  useEffect(() => {
    const worker = getActiveDaemon().id;
    const stops = [
      useFollowedShare.subscribe(({ followed }, before) => {
        if (!followed || followed === before.followed) return;
        if (useOpenBot.getState().open) closeSharedBot();
        showChats();
      }),
      useOpenBot.subscribe(({ open }, before) => {
        if (!open || open === before.open) return;
        if (useFollowedShare.getState().followed) stopFollowing();
        showChats();
      }),
      // Both are read through a project of this worker.
      subscribeActiveDaemon(({ id }) => {
        if (id !== worker) leaveColumnGuest();
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);
}
