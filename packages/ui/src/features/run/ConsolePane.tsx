/**
 * ConsolePane — scrollable log output for a single launch process.
 *
 * Reads `logsOutput` from the sandbox store, filters to the active scope +
 * process name via `selectLogs`, and renders each line with stream-aware color
 * coding (stdout = default, stderr = text-destructive). Auto-scrolls on new
 * output.
 *
 * Two variants:
 *  - `full` (default) — fills its parent; the body of a console-process tab.
 *  - `drawer` — a collapsible bottom drawer (collapsed by default) that shows the
 *    last line as a tail; used beneath a preview webview.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { useSandboxStore, type LogEntry } from '@/store/sandbox';
import { setConsoleDrawerOpen, useConsoleDrawerOpen } from './console-drawer';
import { selectLogs } from './select-logs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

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
}

function LogLines({ entries, scrollRef }: { entries: LogEntry[]; scrollRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div
      ref={scrollRef}
      data-testid="run-console-log-lines"
      className="mf-editor-selectable min-h-0 flex-1 overflow-y-auto px-3 pt-0 pb-2.5 font-mono text-sm leading-relaxed"
    >
      {entries.length === 0 ? (
        <span className="text-muted-foreground">No output yet.</span>
      ) : (
        entries.map((entry) => (
          <div
            key={entry.seq}
            data-stream={entry.stream}
            className={entry.stream === 'stderr' ? 'text-destructive' : 'text-foreground'}
          >
            {entry.data}
          </div>
        ))
      )}
    </div>
  );
}

function LogCountChip({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Badge variant="secondary" className="shrink-0 font-mono">
      {count} logs
    </Badge>
  );
}

function ClearButton({ onClear }: { onClear: () => void }) {
  return (
    <Button data-testid="run-console-clear" variant="ghost" size="icon-xs" aria-label="Clear console" onClick={onClear}>
      <Trash2 />
    </Button>
  );
}

export function ConsolePane({ scopeKey, processName, variant = 'full' }: ConsolePaneProps) {
  const logsOutput = useSandboxStore((s) => s.logsOutput);
  const clearLogsForProcess = useSandboxStore((s) => s.clearLogsForProcess);
  const entries = selectLogs(logsOutput, scopeKey, processName);

  const scrollRef = useRef<HTMLDivElement>(null);
  const expanded = useConsoleDrawerOpen(scopeKey, processName);
  const { height, onPointerDown, onPointerMove, onPointerUp } = useDrawerResize(DRAWER_DEFAULT_H);

  // Auto-scroll to the bottom whenever new entries arrive (when the body is shown).
  const showBody = variant === 'full' || expanded;
  useEffect(() => {
    if (!showBody) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length, showBody, height]);

  const onClear = () => clearLogsForProcess(scopeKey, processName);

  if (variant === 'drawer') {
    const tail = entries.length > 0 ? entries[entries.length - 1]!.data : 'No output yet.';
    return (
      <div data-testid="run-console-drawer" className="flex shrink-0 flex-col bg-card">
        {expanded && (
          <DrawerResizeHandle onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />
        )}
        <div className={`flex h-7 shrink-0 items-center gap-2 pr-2 pl-3 ${expanded ? '' : 'border-t border-border'}`}>
          <button
            data-testid="run-console-drawer-toggle"
            type="button"
            onClick={() => setConsoleDrawerOpen(scopeKey, processName, !expanded)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <ChevronDown
              className={`size-3 shrink-0 text-muted-foreground transition-transform ${expanded ? '' : '-rotate-90'}`}
            />
            <span className="shrink-0 text-xs font-semibold text-muted-foreground">Console</span>
            <LogCountChip count={entries.length} />
            {!expanded && (
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{tail}</span>
            )}
          </button>
          <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
            <ClearButton onClear={onClear} />
          </span>
        </div>
        {expanded && (
          <div data-testid="run-console-log-area" style={{ height }} className="flex flex-col border-t border-border">
            <LogLines entries={entries} scrollRef={scrollRef} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="run-console-pane" className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-border pr-1.5 pl-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs font-semibold text-muted-foreground">Console</span>
          <LogCountChip count={entries.length} />
        </div>
        <ClearButton onClear={onClear} />
      </div>
      <LogLines entries={entries} scrollRef={scrollRef} />
    </div>
  );
}
