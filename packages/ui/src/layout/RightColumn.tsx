import { useEffect, useLayoutEffect, useRef } from 'react';
import { PanelRight } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FilesPanel } from '@/features/files/FilesPanel';
import { useDirectBot } from '@/features/projects/bot-directory';
import { SectionsMenu } from '@/features/session-panel/SectionsMenu';
import { PANEL_CONTROLS, SessionPanel } from '@/features/session-panel/SessionPanel';
import { SessionSides } from '@/features/session-panel/SessionSides';
import { useBootRestoring } from '@/features/sessions/runtime/boot-restore';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { cn } from '@/lib/utils';
import { useLayoutStore } from '@/store/layout';
import { shownSide, useRightColumn, type ColumnSide } from '@/store/right-column';
import { TitleBarButton } from './TitleBarButton';
import { useColumnDismiss } from './use-column-dismiss';

const WIDTH = 300;
/** What each pane beside the column keeps, or the column has no place of its own. */
export const PANE_BESIDE_COLUMN = 480;
const NAMES: Record<ColumnSide, string> = { session: 'Session', files: 'Files' };

function useColumnFit(host: HTMLElement | null, panes: number, overview: boolean) {
  const restoring = useBootRestoring();
  useLayoutEffect(() => {
    // The draft can be wider than the restored split until the last chat opens.
    if (!host || restoring) return;
    const measure = (width: number) => {
      const room = WIDTH + panes * PANE_BESIDE_COLUMN + panes - 1;
      if (width > 0) useRightColumn.getState().measure(!overview && width >= room);
    };
    measure(host.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => entry && measure(entry.contentRect.width));
    observer.observe(host);
    return () => observer.disconnect();
  }, [host, panes, overview, restoring]);
}

function ColumnHeader({ side }: { side: ColumnSide }) {
  const sides = useRightColumn((s) => s.sides);
  const show = useRightColumn((s) => s.show);
  return (
    <header data-drag-region className="flex h-12 shrink-0 items-center gap-1 pr-10 pl-2">
      {sides.length > 1 ? (
        <Tabs value={side} onValueChange={(next) => show(next as ColumnSide)}>
          <TabsList aria-label="Right column" className="gap-1 bg-transparent p-0">
            {sides.map((id) => (
              <TabsTrigger
                key={id}
                value={id}
                data-testid={`right-column-${id}`}
                className="h-7 flex-none px-2.5 text-body data-[state=active]:bg-chrome-chip data-[state=active]:shadow-none"
              >
                {NAMES[id]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : (
        <h2 className="px-2.5 text-body font-semibold">{NAMES[side]}</h2>
      )}
      <span className="flex-1" />
      {side === 'session' && <SectionsMenu />}
    </header>
  );
}

function ColumnToggle({ side }: { side: ColumnSide | null }) {
  const toggle = useRightColumn((s) => s.toggle);
  const last = useRightColumn((s) => (s.sides.includes(s.side) ? s.side : s.sides[0]));
  if (!last) return null;
  const name = NAMES[side ?? last].toLowerCase();
  return (
    <TitleBarButton
      testId="right-column-toggle"
      data-right-column-toggle
      data-tut="session-rail"
      label={`${side ? 'Hide' : 'Show'} ${name}`}
      shortcut={(side ?? last) === 'session' ? 'chat.session-details' : undefined}
      on={side != null}
      className="absolute top-2 right-1 z-40 aria-pressed:text-accent-ink"
      onClick={() => toggle()}
    >
      <PanelRight className="size-4" />
    </TitleBarButton>
  );
}

/** Session and Files in one column at the window's right edge. Where it has no room it slides over the edge for a moment. */
export function RightColumn({ host, workspace }: { host: HTMLElement | null; workspace: boolean }) {
  const rootRef = useRef<HTMLElement>(null);
  const conversation = useLayoutStore((s) => s.activeSessionId);
  const chatLit = useLayoutStore((s) => s.layout.top.includes('chat'));
  const overview = !!useDirectBot(conversation)?.coordinator;
  const side = useRightColumn(shownSide);
  const fits = useRightColumn((s) => s.fits);
  useColumnFit(host, chatLit && workspace ? 2 : 1, overview);
  useColumnDismiss(rootRef, side != null && !fits);
  useEffect(() => useRightColumn.getState().dismiss(), [conversation]);

  useShortcutAction('chat.session-details', () => {
    const column = useRightColumn.getState();
    if (!column.sides.includes('session')) return;
    column.toggle('session');
    requestAnimationFrame(() =>
      rootRef.current
        ?.querySelector('[data-testid="session-panel-sections"]')
        ?.querySelector<HTMLElement>(PANEL_CONTROLS)
        ?.focus(),
    );
  });

  return (
    <>
      <SessionSides files={workspace} />
      <ColumnToggle side={side} />
      {side && (
        <aside
          ref={rootRef}
          data-testid="right-column"
          data-mode={fits ? 'inline' : 'overlay'}
          // A native preview draws above the page, so it steps aside for the floating column.
          data-preview-overlay={fits ? undefined : ''}
          aria-label={NAMES[side]}
          style={{ width: WIDTH }}
          className={cn(
            'flex min-h-0 shrink-0 flex-col border-l border-(--pane-line) bg-sidebar',
            !fits &&
              'absolute inset-y-0 right-0 z-30 max-w-full shadow-mf-pop transition-transform duration-200 ease-out motion-reduce:transition-none starting:translate-x-full',
          )}
        >
          <ColumnHeader side={side} />
          <MfErrorBoundary part={`the ${NAMES[side].toLowerCase()} panel`} resetKey={`${side}:${conversation}`}>
            {side === 'session' ? <SessionPanel /> : <FilesPanel />}
          </MfErrorBoundary>
        </aside>
      )}
    </>
  );
}
