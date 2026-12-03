import { useSidebar } from '@/components/ui/sidebar';
import { UsageCapsule } from '@/features/quota/UsageCapsule';
import { UI_SCALE_FACTORS, useTheme } from '@/store/theme';
import { isTauriRuntime } from '@/lib/host/detect';
import { Button } from '@/components/ui/button';
import { SidebarLeftGlyph } from './surface-icons';

function useWindowZoom() {
  const scale = useTheme((s) => s.uiScale);
  return isTauriRuntime() ? UI_SCALE_FACTORS[scale] : 1;
}

export function TitleBar() {
  const { open } = useSidebar();
  const zoom = useWindowZoom();
  return (
    <header
      data-testid="title-bar"
      data-drag-region
      className="flex h-12 shrink-0 items-center bg-(image:--column-header) [contain:inline-size]"
    >
      {open && (
        <div className="min-w-0 flex-1 pr-1" style={{ paddingLeft: 80 / zoom }}>
          <UsageCapsule width="100%" />
        </div>
      )}
    </header>
  );
}

export function ShowSidebar() {
  const { open, setOpen } = useSidebar();
  const zoom = useWindowZoom();
  if (open) return null;
  return (
    <div className="shrink-0" style={{ paddingLeft: Math.max(0, 80 / zoom - 55) }}>
      <Button
        data-testid="show-sidebar-button"
        aria-label="Show sidebar"
        variant="ghost"
        size="icon-sm"
        onClick={() => setOpen(true)}
      >
        <SidebarLeftGlyph size={16} />
      </Button>
    </div>
  );
}
