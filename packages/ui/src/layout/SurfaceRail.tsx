import { createContext, useContext } from 'react';
import { CodeXml, Maximize2, Minimize2 } from 'lucide-react';
import { usePageShown } from '@/features/projects/page/use-page-shown';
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
  const page = usePageShown() && id === 'chat';
  const shown = view === 'chats' && panes[id] && isSurfaceLit(layout, id);
  const floor = shown && isSurfaceFloor(layout, id);
  const name = page ? 'page' : id;
  const Icon = id === 'workspace' ? CodeXml : shown ? Maximize2 : Minimize2;
  return (
    <TitleBarButton
      testId={`surface-rail-${id}`}
      data-tut={id === 'workspace' ? 'workspace' : undefined}
      label={`${shown ? 'Hide' : 'Show'} ${name}`}
      shortcut={id === 'chat' ? 'workspace.toggle-chat' : 'workspace.toggle-workspace'}
      className="aria-pressed:text-accent-ink"
      on={shown && !page}
      disabledReason={floor ? `Only ${name} is open` : undefined}
      onClick={() => activateSurface(id)}
    >
      <Icon className="size-4" />
    </TitleBarButton>
  );
}
