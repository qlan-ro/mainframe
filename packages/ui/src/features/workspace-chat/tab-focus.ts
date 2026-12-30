import { useLayoutEffect, type RefObject } from 'react';
import type { AssistantClient } from '@assistant-ui/react';
import { create } from 'zustand';
import { focusComposerOf } from '@/features/chat/composer/focus-composer';
import { useLayoutStore } from '@/store/layout';

interface FocusRequest {
  tabId: string;
  cancel: () => void;
}

const useTabFocus = create<{ request: FocusRequest | null }>(() => ({ request: null }));

export function clearTabFocus(): void {
  useTabFocus.getState().request?.cancel();
}

export function focusTabBody(tabId: string, opener: Element | null): void {
  clearTabFocus();
  const cancel = () => {
    clearTimeout(timeout);
    observer.disconnect();
    unsubscribe();
    useTabFocus.setState({ request: null });
  };
  const observer = new MutationObserver(() => {
    if (opener && !opener.isConnected) cancel();
  });
  if (opener && opener !== document.body) observer.observe(document.body, { childList: true, subtree: true });
  const timeout = setTimeout(cancel, 250);
  const unsubscribe = useLayoutStore.subscribe((state, previous) => {
    const active = state.run?.panes.find((pane) => pane.active === tabId);
    const otherActivated = state.run?.panes.some(
      (pane) =>
        pane.active !== tabId && pane.active !== previous.run?.panes.find((before) => before.id === pane.id)?.active,
    );
    if (!active || otherActivated || state.activeSessionId !== previous.activeSessionId) cancel();
  });
  useTabFocus.setState({ request: { tabId, cancel } });
}

/** What scrolls, so the arrow keys work at once; the whole body while it has nothing to scroll. */
const SCROLLER = '[data-conversation-scroller], [data-mf-chat-thread]';

export function useTabBodyFocus(ref: RefObject<HTMLElement | null>, tabId: string, active: boolean): void {
  const request = useTabFocus((s) => (s.request?.tabId === tabId ? s.request : null));
  useLayoutEffect(() => {
    const body = ref.current;
    if (!request || !active || body == null || useTabFocus.getState().request !== request) return;
    request.cancel();
    // A composer that took it on mounting keeps it.
    if (body.contains(document.activeElement)) return;
    (body.querySelector<HTMLElement>(SCROLLER) ?? body).focus({ preventScroll: true });
  }, [ref, request, active]);
}

/** When the chat moves to the main column, a caret in this tab's message box moves with it. */
export function useCaretToColumn(
  ref: RefObject<HTMLElement | null>,
  threads: AssistantClient['threads'],
  itemId: string,
): void {
  useLayoutEffect(() => {
    const chat = ref.current;
    return () => {
      const focused = document.activeElement;
      if (!focused?.matches('[data-mf-composer-input]') || !chat?.contains(focused)) return;
      if (threads.getState().mainThreadId !== itemId) return;
      // The session's own layout is on screen only after this commit.
      setTimeout(() => {
        if (document.activeElement == null || document.activeElement === document.body) focusComposerOf(undefined);
      });
    };
  }, [ref, threads, itemId]);
}

/** Marks a workspace tab's pill, so its body can tell when the pill holds the focus. */
export const workspaceTabAttr = (tabId: string) => ({ 'data-workspace-tab': tabId }) as const;

/** True while the focus is anywhere in the tab: its body or its pill. */
export function focusInTab(tabId: string, body: HTMLElement | null): boolean {
  const focused = document.activeElement;
  if (focused == null) return false;
  if (body?.contains(focused)) return true;
  return focused.closest<HTMLElement>('[data-workspace-tab]')?.dataset['workspaceTab'] === tabId;
}
