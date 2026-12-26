import { FadeLabel } from '@/components/ui/fade-label';
import { Suspense, lazy, useCallback, useRef, useState } from 'react';
import { ChevronDown, RefreshCw, Trash2, type LucideIcon } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useSandboxStore } from '@/store/sandbox';
import { setConsoleDrawerOpen, useConsoleDrawerOpen } from './console-drawer';
import { lastLine, selectLogs } from './select-logs';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
const LaunchTerminal = lazy(() => import('./LaunchTerminal'));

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
      className="group flex h-1.5 shrink-0 cursor-row-resize touch-none items-center"
      onPointerDown={props.onPointerDown}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
    >
      <div className="h-px w-full bg-border transition-colors group-hover:bg-muted-foreground group-active:bg-primary" />
    </div>
  );
}

interface ConsolePaneProps {
  /** Scope key = `buildLaunchScope(projectId, effectivePath)`. */
  scopeKey: string;
  /** Name of the active launch config / process. */
  processName: string;
  /** `full` (default) fills the parent; `drawer` is a collapsible bottom drawer. */
  variant?: 'full' | 'drawer';
  onRestart?: () => void;
}

export function ConsolePane({ scopeKey, processName, variant = 'full', onRestart }: ConsolePaneProps) {
  const clear = useSandboxStore((s) => s.clearLogsForProcess);
  const entries = useSandboxStore(useShallow((s) => selectLogs(s.logsOutput, scopeKey, processName)));
  const expanded = useConsoleDrawerOpen(scopeKey, processName);
  const { height, ...resize } = useDrawerResize(DRAWER_DEFAULT_H);
  const drawer = variant === 'drawer';
  return (
    <div
      data-testid={drawer ? 'run-console-drawer' : 'run-console-pane'}
      className={`group/console relative flex min-h-0 flex-col bg-card ${drawer ? 'shrink-0' : 'h-full'}`}
    >
      {drawer && expanded && <DrawerResizeHandle {...resize} />}
      {drawer && (
        <DrawerHeader
          expanded={expanded}
          tail={lastLine(entries)}
          onRestart={onRestart}
          onClear={() => clear(scopeKey, processName)}
          toggle={() => setConsoleDrawerOpen(scopeKey, processName, !expanded)}
        />
      )}
      {(!drawer || expanded) && (
        <div
          data-testid="run-console-log-area"
          style={drawer ? { height } : undefined}
          className={`relative flex min-h-0 flex-col ${drawer ? 'border-t' : 'flex-1'}`}
        >
          <Suspense fallback={null}>
            <LaunchTerminal
              key={JSON.stringify([scopeKey, processName])}
              scopeKey={scopeKey}
              processName={processName}
              entries={entries}
            />
          </Suspense>
          {!drawer && (
            <Button
              data-testid="run-console-clear"
              size="xs"
              variant="outline"
              className="absolute top-1 right-2 opacity-0 group-hover/console:opacity-100 focus-visible:opacity-100"
              onClick={() => clear(scopeKey, processName)}
            >
              Clear
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function DrawerAction({
  id,
  label,
  Icon,
  onClick,
}: {
  id: string;
  label: string;
  Icon: LucideIcon;
  onClick: () => void;
}) {
  return (
    <Hint label={label}>
      <Button
        data-testid={`run-console-${id}`}
        aria-label={label}
        variant="ghost"
        size="icon-xs"
        className="opacity-0 group-hover/console:opacity-100 focus-visible:opacity-100"
        onClick={onClick}
      >
        <Icon />
      </Button>
    </Hint>
  );
}

function DrawerHeader({
  expanded,
  tail,
  onRestart,
  onClear,
  toggle,
}: {
  expanded: boolean;
  tail?: string;
  onRestart?: () => void;
  onClear: () => void;
  toggle: () => void;
}) {
  return (
    <div className="flex h-7 shrink-0 items-center gap-2 border-t pr-2 pl-3">
      <Button
        data-testid="run-console-drawer-toggle"
        aria-expanded={expanded}
        variant="ghost"
        size="xs"
        className="min-w-0 flex-1 justify-start"
        onClick={toggle}
      >
        <ChevronDown className={expanded ? '' : '-rotate-90'} />
        Console
        {!expanded && (
          <FadeLabel className="font-mono text-xs text-muted-foreground">{tail ?? 'No output yet'}</FadeLabel>
        )}
      </Button>
      {onRestart && <DrawerAction id="restart" label="Restart server" Icon={RefreshCw} onClick={onRestart} />}
      <DrawerAction id="clear" label="Clear" Icon={Trash2} onClick={onClear} />
    </div>
  );
}
