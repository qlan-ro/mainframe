import { useSidebar } from '@/components/ui/sidebar';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { TitleBarActions } from './TitleBarActions';
import { UI_SCALE_FACTORS, useTheme } from '@/store/theme';
import { isTauriRuntime } from '@/lib/host/detect';
import { SurfaceRail } from './SurfaceRail';
import { TitleBarButton } from './TitleBarButton';
import { SidebarLeftGlyph } from './surface-icons';
import { UpdateButton } from './UpdateButton';

/** Clears the window's traffic lights, which don't grow with the page zoom. */
function useTrafficLightInset() {
  const scale = useTheme((s) => s.uiScale);
  return 80 / (isTauriRuntime() ? UI_SCALE_FACTORS[scale] : 1);
}

export function TitleBar() {
  const { open } = useSidebar();
  const inset = useTrafficLightInset();
  return (
    <header
      data-testid="title-bar"
      data-drag-region
      className="@container/title-bar flex h-12 shrink-0 items-center bg-(image:--column-header)"
    >
      {open && (
        <div className="min-w-0 flex-1 pr-2" style={{ paddingLeft: inset }}>
          <TitleBarActions />
        </div>
      )}
    </header>
  );
}

/** Leads the main column's header. With the sidebar hidden it carries the surface switcher and the updates too. */
export function SidebarToggle() {
  const { open, toggleSidebar } = useSidebar();
  const inset = useTrafficLightInset();
  const label = open ? 'Hide sidebar' : 'Show sidebar';
  const chord = chordHint('sessions.toggle-sidebar');
  return (
    <div className="flex shrink-0 items-center gap-1 pl-1" style={open ? undefined : { paddingLeft: inset }}>
      {!open && <SurfaceRail />}
      <TitleBarButton
        testId={open ? 'hide-sidebar-button' : 'show-sidebar-button'}
        label={label}
        hint={chord == null ? label : `${label}\u00a0\u00a0${chord}`}
        onClick={toggleSidebar}
      >
        <SidebarLeftGlyph size={16} />
      </TitleBarButton>
      {!open && <UpdateButton />}
    </div>
  );
}
