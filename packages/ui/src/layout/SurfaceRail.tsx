import { createContext, useContext } from 'react';
import { CodeXml } from 'lucide-react';
import { ChatIcon } from '@/components/ui/glyphs';
import { chordHint } from '@/features/shortcuts/chord-hint';
import type { SurfaceId } from '@/store/layout';
import { isSurfaceFloor, isSurfaceLit, useLayoutStore } from '@/store/layout';
import { useUiPrefs } from '@/store/ui-prefs';
import { activateSurface } from './surface-navigation';
import { TitleBarButton } from './TitleBarButton';

export const VisiblePanes = createContext({ chat: true, workspace: true });

export function SurfaceRail({ id = 'workspace' }: { id?: SurfaceId }) {
  const panes = useContext(VisiblePanes);
  const view = useUiPrefs((s) => s.sidebarView);
  const layout = useLayoutStore((s) => s.layout);
  const lit = view === 'chats' && panes[id] && isSurfaceLit(layout, id);
  const floor = lit && isSurfaceFloor(layout, id);
  const Icon = id === 'chat' ? ChatIcon : CodeXml;
  const label = floor ? `Only ${id} is open` : `${lit ? 'Hide' : 'Show'} ${id}`;
  const chord = chordHint(id === 'chat' ? 'workspace.toggle-chat' : 'workspace.toggle-workspace');
  return (
    <TitleBarButton
      testId={`surface-rail-${id}`}
      data-tut={id === 'workspace' ? 'workspace' : undefined}
      label={label}
      hint={floor || !chord ? label : `${label}  ${chord}`}
      className="aria-pressed:text-accent-ink"
      on={lit}
      aria-disabled={floor || undefined}
      onClick={() => !floor && activateSurface(id)}
    >
      <Icon className="size-4" />
    </TitleBarButton>
  );
}
