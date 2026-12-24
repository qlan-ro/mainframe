import { useEffect, useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useUiPrefs } from '@/store/ui-prefs';
import { stopFollowing, useFollowedShare } from '../../branch-view/navigation';
import { closeSharedBot, useOpenBot } from '../../shared-bots/api';
import { endTurn, useOpening } from '../navigation-turn';
import { leaveAwaySession, useAwaySession } from './away-session';
import { leaveColumnGuest } from './column-guest';

/** Opening one is a pick like any other: it ends whatever was on its way, and shows over any view. */
function arrive(): void {
  endTurn();
  const { sidebarView, setSidebarView } = useUiPrefs.getState();
  if (sidebarView !== 'chats') setSidebarView('chats');
}

/** Runs once in the shell: keeps the main column to one guest, and ends its visit when another session or worker opens. */
export function useColumnGuests(): void {
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const behind = useRef(mainThreadId);
  useEffect(() => {
    if (behind.current === mainThreadId) return;
    behind.current = mainThreadId;
    leaveColumnGuest();
    // A session opened here while one on another worker was still on its way: this one is the last pick.
    const { session } = useOpening.getState();
    if (session && session.workerId !== getActiveDaemon().id) endTurn();
  }, [mainThreadId]);
  useEffect(() => {
    const worker = getActiveDaemon().id;
    const stops = [
      useFollowedShare.subscribe(({ followed }, before) => {
        if (!followed || followed === before.followed) return;
        if (useOpenBot.getState().open) closeSharedBot();
        leaveAwaySession();
        arrive();
      }),
      useOpenBot.subscribe(({ open }, before) => {
        if (!open || open === before.open) return;
        if (useFollowedShare.getState().followed) stopFollowing();
        leaveAwaySession();
        arrive();
      }),
      useAwaySession.subscribe(({ away }, before) => {
        if (!away || away === before.away) return;
        if (useFollowedShare.getState().followed) stopFollowing();
        if (useOpenBot.getState().open) closeSharedBot();
        arrive();
      }),
      // A guest is read through a project of this worker, or was opened from it.
      subscribeActiveDaemon(({ id }) => {
        if (id !== worker) leaveColumnGuest();
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);
}
