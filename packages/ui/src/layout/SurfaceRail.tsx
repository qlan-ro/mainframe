import { CodeXml } from 'lucide-react';
import { ChatIcon } from '@/components/ui/glyphs';
import { chordHint } from '@/features/shortcuts/chord-hint';
import type { ShortcutId } from '@/features/shortcuts/registry';
import type { SurfaceId } from '@/store/layout';
import { isSurfaceFloor, isSurfaceLit, useLayoutStore } from '@/store/layout';
import { useUiPrefs } from '@/store/ui-prefs';
import { activateSurface } from './surface-navigation';
import { TitleBarButton } from './TitleBarButton';

interface SurfaceDef {
  id: SurfaceId;
  label: string;
  icon: typeof ChatIcon;
  shortcut: ShortcutId;
}

const SURFACES: SurfaceDef[] = [
  { id: 'chat', label: 'Chat', icon: ChatIcon, shortcut: 'workspace.toggle-chat' },
  { id: 'workspace', label: 'Workspace', icon: CodeXml, shortcut: 'workspace.toggle-workspace' },
];

export function SurfaceRail() {
  const layout = useLayoutStore((s) => s.layout);

  const view = useUiPrefs((s) => s.sidebarView);

  return (
    <div
      role="group"
      aria-label="View"
      data-testid="surface-rail"
      className="flex shrink-0 gap-px rounded-[10px] bg-chrome-chip p-0.5"
    >
      {SURFACES.map(({ id, label, icon: Icon, shortcut }) => {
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
            className="h-6.5 aria-pressed:bg-background aria-pressed:text-accent-ink aria-pressed:shadow-xs"
            on={isSurfaceLit(layout, id)}
            aria-disabled={floor || undefined}
            onClick={() => !floor && activateSurface(id)}
          >
            <Icon className="size-4" />
          </TitleBarButton>
        );
      })}
    </div>
  );
}
