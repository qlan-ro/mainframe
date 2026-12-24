/**
 * useReturnToChatsOnActivate — D3 seam. Leaving Tasks/Automations/Setup
 * Advisor/Settings for Chats whenever a session is actually ACTIVATED:
 * clicking a session, ⌘N, starting a task session, an automation's
 * "open session", a toast deep-link. All of these resolve to
 * `aui.threads.switchToThread`, which changes `mainThreadId` — so this is
 * the one seam every one of them needs.
 *
 * The initial value is skipped (a ref, not state, so it never re-renders), and
 * so is the last session the app reopens by itself at boot or after a switch of
 * worker: neither is a pick, so the view on screen stays.
 *
 * Does NOT cover picking the session that is already active (no id change, so
 * `mainThreadId` never fires). The search palette calls `setSidebarView('chats')`
 * itself for that.
 */
import { useEffect, useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { wasReopened } from '@/features/sessions/navigation-turn';
import { useUiPrefs } from '@/store/ui-prefs';

export function useReturnToChatsOnActivate(): void {
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const seen = useRef(false);
  const prev = useRef(mainThreadId);

  useEffect(() => {
    if (!seen.current) {
      seen.current = true;
      prev.current = mainThreadId;
      return;
    }
    if (mainThreadId === prev.current) return;
    prev.current = mainThreadId;
    if (wasReopened(mainThreadId)) return;
    const { sidebarView, setSidebarView } = useUiPrefs.getState();
    if (sidebarView !== 'chats') setSidebarView('chats');
  }, [mainThreadId]);
}
