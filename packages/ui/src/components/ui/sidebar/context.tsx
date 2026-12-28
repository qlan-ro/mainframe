import * as React from 'react';
import { cn } from '@/lib/utils';

/** `store/ui-prefs` `SIDEBAR_DEFAULT_WIDTH` mirrors it in px. */
export const SIDEBAR_WIDTH = '316px';
/** 320 for the content, and the panel's hairline. */
const CONTENT_MIN_WIDTH = '321px';
export const SIDEBAR_WIDTH_ICON = '3rem';

/** Below the floor the title bar's controls run out of room beside the traffic lights; above the ceiling the panel stops being chrome. */
export const SIDEBAR_MIN_WIDTH = 264;
export const SIDEBAR_MAX_WIDTH = 536;

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width));
}

export type SidebarState = 'expanded' | 'collapsed';

interface SidebarContextValue {
  state: SidebarState;
  open: boolean;
  setOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  /** Null until dragged — the panel sits at the `SIDEBAR_WIDTH` default. */
  width: number | null;
  setWidth: (width: number) => void;
  /** True mid-drag, so the panel can drop its width transition and track the pointer. */
  resizing: boolean;
  setResizing: (resizing: boolean) => void;
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const context = React.useContext(SidebarContext);
  if (!context) throw new Error('useSidebar must be used within a SidebarProvider.');
  return context;
}

interface SidebarProviderProps extends React.ComponentProps<'div'> {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Seed for a persisted drag width; null keeps the `SIDEBAR_WIDTH` default. */
  defaultWidth?: number | null;
  onWidthChange?: (width: number) => void;
}

/**
 * Owns open/collapsed state. ⌘B lives in the shortcut registry, not here — a
 * `components/ui/` primitive stays passthrough.
 *
 * Two deviations from upstream, both because this is a desktop app: there is no
 * mobile Sheet branch, and state is not persisted to a `sidebar_state` cookie —
 * pass `open`/`onOpenChange` (and `defaultWidth`/`onWidthChange` for the drag
 * width) to drive it from a store instead.
 */
export function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange,
  defaultWidth = null,
  onWidthChange,
  className,
  style,
  children,
  ...props
}: SidebarProviderProps) {
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const open = openProp ?? internalOpen;
  const [width, setWidthState] = React.useState<number | null>(
    defaultWidth == null ? null : clampSidebarWidth(defaultWidth),
  );
  const [resizing, setResizing] = React.useState(false);
  const setWidth = React.useCallback(
    (value: number) => {
      const clamped = clampSidebarWidth(value);
      setWidthState(clamped);
      onWidthChange?.(clamped);
    },
    [onWidthChange],
  );

  const setOpen = React.useCallback(
    (value: boolean) => {
      if (onOpenChange) onOpenChange(value);
      else setInternalOpen(value);
    },
    [onOpenChange],
  );

  const toggleSidebar = React.useCallback(() => setOpen(!open), [open, setOpen]);

  const value = React.useMemo<SidebarContextValue>(
    () => ({
      state: open ? 'expanded' : 'collapsed',
      open,
      setOpen,
      toggleSidebar,
      width,
      setWidth,
      resizing,
      setResizing,
    }),
    [open, setOpen, toggleSidebar, width, setWidth, resizing],
  );

  return (
    <SidebarContext.Provider value={value}>
      <div
        data-slot="sidebar-wrapper"
        style={
          {
            // A narrow window takes from the panel before the content; the dragged width stays saved.
            '--sidebar-width': `clamp(${SIDEBAR_MIN_WIDTH}px, 100vw - ${CONTENT_MIN_WIDTH}, ${width == null ? SIDEBAR_WIDTH : `${width}px`})`,
            '--sidebar-width-icon': SIDEBAR_WIDTH_ICON,
            ...style,
          } as React.CSSProperties
        }
        className={cn('group/sidebar-wrapper flex h-full w-full has-data-[variant=inset]:bg-sidebar', className)}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}
