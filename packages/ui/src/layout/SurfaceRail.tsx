import { chordHint } from '@/features/shortcuts/chord-hint';
import type { ShortcutId } from '@/features/shortcuts/registry';
import type { SurfaceId } from '@/store/layout';
import { isSurfaceFloor, isSurfaceLit, useLayoutStore } from '@/store/layout';
import { useUiPrefs } from '@/store/ui-prefs';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { surfaceNavigation } from './surface-navigation';
import { TitleBarButton } from './TitleBarButton';

interface SurfaceDef {
  id: SurfaceId;
  label: string;
  shortcut: ShortcutId;
}

const SURFACES: SurfaceDef[] = [
  { id: 'chat', label: 'Chat', shortcut: 'workspace.toggle-chat' },
  { id: 'workspace', label: 'Workspace', shortcut: 'workspace.toggle-workspace' },
];

export function SurfaceRail() {
  const layout = useLayoutStore((s) => s.layout);
  const toggleSurface = useLayoutStore((s) => s.toggleSurface);

  const view = useUiPrefs((s) => s.sidebarView);

  function activate(id: SurfaceId) {
    const open = isSurfaceLit(layout, id);
    if (!open) toggleSurface(id);
    if (view !== 'chats') {
      surfaceNavigation.pending = id;
      useUiPrefs.getState().setSidebarView('chats');
    } else if (!open || surfaceNavigation.hidden === id) {
      emitSurfaceIntent({ type: 'activate-surface', surface: id });
    } else {
      toggleSurface(id);
    }
  }
  return (
    <div role="group" aria-label="View" data-testid="surface-rail" className="flex shrink-0 gap-0.5">
      {SURFACES.map(({ id, label, shortcut }) => {
        const chord = chordHint(shortcut);
        // Dynamic floor: the single lit surface (whichever it is) can't be toggled
        // off. `aria-disabled`, not `disabled`, so the tooltip can say why.
        const floor = view === 'chats' && isSurfaceFloor(layout, id);
        const hint = chord == null ? label : `${label}\u00a0\u00a0${chord}`;
        return (
          <TitleBarButton
            key={id}
            testId={`surface-rail-${id}`}
            data-tut={id === 'workspace' ? 'workspace' : undefined}
            label={label}
            hint={floor ? `${label} is the only surface left` : hint}
            size="sm"
            on={isSurfaceLit(layout, id)}
            aria-disabled={floor || undefined}
            onClick={() => !floor && activate(id)}
          >
            {label}
          </TitleBarButton>
        );
      })}
    </div>
  );
}
