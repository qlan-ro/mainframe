import { useCallback, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { TabFacts } from '@/features/workspace-tab/TabFacts';
import { cn } from '@/lib/utils';
import { setConsoleDrawerOpen, useConsoleDrawerOpen } from './console-drawer';
import { LaunchOutput, useLaunchOutput, type LaunchRef } from './LaunchOutput';
import { RunState } from './RunState';
import { lastLine } from './select-logs';

const DRAWER_DEFAULT_H = 150;
const DRAWER_MIN_H = 60;

/** Drag-to-resize state for the drawer's log area. Dragging up grows it. */
function useDrawerResize(initial: number) {
  const [height, setHeight] = useState(initial);
  const dragging = useRef(false);
  const startY = useRef(0);
  const startH = useRef(0);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      dragging.current = true;
      startY.current = e.clientY;
      startH.current = height;
      // Capture so the drag keeps tracking when the pointer leaves the thin
      // handle. Guard for envs without Pointer Capture (jsdom) — the move handler
      // still drives the resize there.
      try {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        /* expected: no Pointer Capture support (test env) */
      }
    },
    [height],
  );

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragging.current) return;
    setHeight(Math.max(DRAWER_MIN_H, startH.current + (startY.current - e.clientY)));
  }, []);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    dragging.current = false;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* expected: no Pointer Capture support (test env) */
    }
  }, []);

  return { height, onPointerDown, onPointerMove, onPointerUp };
}

function DrawerResizeHandle(props: {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
}) {
  return (
    <div
      data-testid="run-console-resize"
      role="separator"
      aria-orientation="horizontal"
      className="group absolute inset-x-0 top-0 z-10 flex h-1.5 cursor-row-resize touch-none items-start"
      onPointerDown={props.onPointerDown}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
    >
      <div className="h-px w-full transition-colors group-hover:bg-muted-foreground group-active:bg-primary" />
    </div>
  );
}

/** What a page's server prints, as the line under the page. It opens to all of the output. */
export function ConsoleDrawer({ end, ...launch }: LaunchRef & { end?: ReactNode }) {
  const { scopeKey, processName } = launch;
  const tail = lastLine(useLaunchOutput(launch));
  const expanded = useConsoleDrawerOpen(scopeKey, processName);
  const { height, ...resize } = useDrawerResize(DRAWER_DEFAULT_H);
  const toggle = (
    <button
      key="output"
      type="button"
      data-testid="run-console-drawer-toggle"
      aria-expanded={expanded}
      className="-ml-1 flex min-w-0 flex-1 items-center gap-2 rounded-sm px-0.5 text-left hover:text-foreground focus-visible:focus-line"
      onClick={() => setConsoleDrawerOpen(scopeKey, processName, !expanded)}
    >
      <ChevronRight className={cn('size-3.5 shrink-0', expanded && 'rotate-90')} aria-hidden />
      Output
      {!expanded && <FadeLabel className="font-mono">{tail ?? 'nothing yet'}</FadeLabel>}
    </button>
  );
  return (
    <div data-testid="run-console-drawer" className="relative flex min-h-0 shrink-0 flex-col">
      {expanded && <DrawerResizeHandle {...resize} />}
      <TabFacts
        facts={[toggle]}
        end={
          <>
            {end}
            <RunState scopeKey={scopeKey} name={processName} />
          </>
        }
      />
      {expanded && (
        <div data-testid="run-console-log-area" style={{ height }} className="relative flex min-h-0 flex-col">
          <LaunchOutput {...launch} />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-3 bg-linear-to-b from-background to-transparent"
          />
        </div>
      )}
    </div>
  );
}
