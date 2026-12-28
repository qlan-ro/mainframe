import { useSyncExternalStore } from 'react';
import { useLayoutStore } from '@/store/layout';
import { useDelegatedGates } from '../chat/gates/delegated-gates-store';
import type { RequestToast } from './RequestToastBody';

function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['inert'] });
  for (const surface of document.querySelectorAll('[data-surface]')) {
    observer.observe(surface, { attributes: true, attributeFilter: ['class'] });
  }
  return () => observer.disconnect();
}
const idle = () => () => {};
function visibility() {
  const home = document.querySelector('[data-testid="home-overview"] [data-testid="needs-you"]');
  const chat = !document.querySelector('[data-surface="chat"].invisible');
  const workspace = !document.querySelector('[data-surface="workspace"].invisible');
  if (chat && home && !home.closest('[inert]')) return 'home';
  return !chat ? 'workspace' : workspace ? 'both' : 'chat';
}

export function useVisibleRequests(selected: string | undefined, enabled: boolean) {
  const surfaces = useSyncExternalStore(enabled ? subscribe : idle, visibility);
  const workspace = useLayoutStore((s) => (s.layout.top.includes('workspace') ? s.run : null));
  const delegated = useDelegatedGates((s) => s.byTask);
  const active = surfaces === 'workspace' ? undefined : selected;
  const visible = new Set([active]);
  if (surfaces === 'workspace' || surfaces === 'both')
    for (const pane of workspace?.panes ?? []) {
      const tab = pane.tabs.find((item) => item.id === pane.active);
      if (tab?.kind === 'chat') visible.add(tab.chatId);
    }
  const pinned = Object.values(delegated).filter((task) => visible.has(task.parentChatId));
  const visibleRequest = (request: RequestToast) =>
    request.kind === 'gate' &&
    (surfaces === 'home' ||
      visible.has(request.chatId) ||
      pinned.some(
        (task) =>
          task.chatId === request.chatId &&
          task.entries.some((entry) => request.key === JSON.stringify([task.chatId, 'gate', entry.requestId])),
      ));
  return { active, visible: visibleRequest };
}
