import { useShortcutAction } from '@/features/shortcuts/action-store';
import { isSurfaceLit, useLayoutStore, type SurfaceId } from '@/store/layout';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useUiPrefs } from '@/store/ui-prefs';

export const surfaceNavigation: { pending: SurfaceId | null; hidden: SurfaceId | null } = {
  pending: null,
  hidden: null,
};

export function activateSurface(id: SurfaceId) {
  const { layout, toggleSurface } = useLayoutStore.getState();
  const { sidebarView, setSidebarView } = useUiPrefs.getState();
  if (sidebarView !== 'chats') {
    surfaceNavigation.pending = id;
    setSidebarView('chats');
  } else if (!isSurfaceLit(layout, id) || surfaceNavigation.hidden === id) {
    emitSurfaceIntent({ type: 'activate-surface', surface: id });
  } else {
    toggleSurface(id);
  }
}

export function useSurfaceShortcuts() {
  useShortcutAction('workspace.toggle-chat', () => activateSurface('chat'));
  useShortcutAction('workspace.toggle-workspace', () => activateSurface('workspace'));
}
