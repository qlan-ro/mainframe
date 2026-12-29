import { VisiblePanes } from './SurfaceRail';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import {
  lazy,
  Suspense,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { ChatSurface } from '@/features/sessions/new-thread/ChatSurface';
import { useLayoutStore, type SurfaceId } from '@/store/layout';
import { emitSurfaceIntent, onSurfaceIntent } from '@/store/surface-intents';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { subscribeToTerminalIntents } from '@/store/terminal-intent-subscriber';
import { subscribeToUrlTabIntents } from '@/store/url-tab-intent-subscriber';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { SplitDivider } from '@/components/ui/split-divider';
import { cn } from '@/lib/utils';
import { surfaceNavigation } from './surface-navigation';
import { useWorkspaceSlide, type SlidePhase } from './use-workspace-slide';

import { ChatColumnHeader } from '@/features/chat/thread/ChatColumnHeader';
import { SidebarToggle } from './TitleBar';
import { TitleBarWorkspace } from './TitleBarWorkspace';
import { PANE_BESIDE_COLUMN, RightColumn } from './RightColumn';
import { shownSide, useRightColumn } from '@/store/right-column';

const WorkspaceSurface = lazy(() =>
  import('./surfaces/WorkspaceSurface').then((m) => ({ default: m.WorkspaceSurface })),
);

const PANEL_LAYOUT = 'flex flex-col overflow-hidden bg-background';

const MIN_CHAT = 320;
const MIN_WORKSPACE = 320;
const SPLIT_MIN_WIDTH = MIN_CHAT + MIN_WORKSPACE + 1;
const PANEL_WIDTH =
  'w-[max(var(--mf-workspace-min),min(var(--mf-workspace-frac)*100cqw-1px,100cqw-var(--mf-chat-min)-1px))]';
/** Room for the right column's button, which stands over the last header while the column is away. */
const EDGE_ROOM = 'pr-[calc(var(--mf-edge-room)+0.25rem)]';
const SINGLE_PANE = 'absolute inset-0 w-full';

function useNarrowRow(ref: RefObject<HTMLDivElement | null>) {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    const update = (width: number) => setNarrow(width > 0 && width < SPLIT_MIN_WIDTH);
    update(row.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.target === row) update(entry.contentRect.width);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [ref]);
  return narrow;
}

/** Opens and toggles surfaces on the app's intents and shortcuts. One stable subscription each. */
function useSurfaceIntents(select: (surface: SurfaceId) => void) {
  useEffect(() => {
    const unsubscribe = onSurfaceIntent((intent) => {
      if (intent.type === 'open-artifact-tab') {
        const scopeKey = useActiveBasesStore.getState().scopeKey ?? undefined;
        const daemonId = getActiveDaemon().id;
        const id = 'artifact-' + crypto.randomUUID();
        useLayoutStore
          .getState()
          .addRunTab({ kind: 'artifact', id, scopeKey, daemonId, artifact: intent.target, title: intent.title });
        select('workspace');
        return;
      }
      if (intent.type !== 'activate-surface') return;
      select(intent.surface);
      const state = useLayoutStore.getState();
      if (!state.layout.top.includes(intent.surface)) state.toggleSurface(intent.surface);
    });
    const pending = surfaceNavigation.pending;
    surfaceNavigation.pending = null;
    if (pending) emitSurfaceIntent({ type: 'activate-surface', surface: pending });
    return unsubscribe;
  }, [select]);
  // open-file / reveal-file: opens tabs + lights the workspace.
  useEffect(() => subscribeToFileIntents(), []);
  // new-terminal: resolves cwd, creates PTY+xterm, adds a tab.
  useEffect(() => subscribeToTerminalIntents(), []);
  // open-url-tab: normalizes the URL and adds the tab.
  useEffect(() => subscribeToUrlTabIntents(), []);

  // Goes through the intent rather than calling the terminal store: the
  // subscriber resolves the cwd, spawns the PTY and lights the surface, so the
  // chord and the picker row can never diverge.
  useShortcutAction('workspace.search-files', () => emitSurfaceIntent({ type: 'open-file-picker' }));
  useShortcutAction('workspace.new-terminal', () => emitSurfaceIntent({ type: 'new-terminal' }));
  useShortcutAction('workspace.new-url-tab', () => emitSurfaceIntent({ type: 'open-url-tab' }));
}

interface WorkspacePanelProps {
  phase: SlidePhase;
  beside: boolean;
  single: boolean;
  hidden: boolean;
  select: (surface: SurfaceId) => void;
}

function WorkspacePanel({ phase, beside, single, hidden, select }: WorkspacePanelProps) {
  if (phase === 'closed') return null;
  const leaving = phase === 'closing';
  const sliding = beside && (phase === 'opening' || leaving);
  return (
    <div
      data-surface="workspace"
      data-slide={phase}
      inert={hidden || leaving}
      onFocusCapture={() => select('workspace')}
      onPointerDownCapture={() => select('workspace')}
      className={cn(
        'relative min-w-0 overflow-hidden bg-background',
        !beside && 'flex-1',
        single && SINGLE_PANE,
        hidden && 'invisible opacity-0',
        beside && 'shrink-0',
        beside && (leaving ? 'w-0' : PANEL_WIDTH),
        sliding
          ? 'transition-[width] duration-[320ms] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none'
          : 'transition-none',
        beside && phase === 'opening' && 'starting:w-0',
      )}
    >
      <div className={cn('absolute inset-y-0 left-0', PANEL_LAYOUT, beside ? PANEL_WIDTH : 'w-full')}>
        <header
          data-drag-region
          className={cn('@container/trailing flex h-12 shrink-0 items-center border-b border-(--pane-line)', EDGE_ROOM)}
        >
          {!beside && <SidebarToggle />}
          <TitleBarWorkspace />
        </header>
        <Suspense fallback={null}>
          <WorkspaceSurface leaving={leaving} visible={!hidden} />
        </Suspense>
      </div>
    </div>
  );
}

function useSurfaceSelection() {
  const [selected, select] = useState<SurfaceId>('chat');
  useEffect(
    () =>
      useLayoutStore.subscribe((next, prev) => {
        if (next.activeSessionId !== prev.activeSessionId) select('chat');
        else if (
          next.run !== prev.run &&
          next.layout.top.includes('workspace') &&
          next.run?.panes.some((pane) => pane.active !== prev.run?.panes.find((old) => old.id === pane.id)?.active)
        ) {
          select('workspace');
        }
      }),
    [],
  );
  return { selected, select };
}

function ChatPanel({
  single,
  last,
  hidden,
  select,
}: {
  single: boolean;
  /** Nothing stands to its right. */
  last: boolean;
  hidden: boolean;
  select: (surface: SurfaceId) => void;
}) {
  return (
    <div
      data-surface="chat"
      inert={hidden}
      onFocusCapture={() => select('chat')}
      onPointerDownCapture={() => select('chat')}
      className={cn('min-w-0 flex-1', PANEL_LAYOUT, single && SINGLE_PANE, hidden && 'invisible opacity-0')}
    >
      <ChatColumnHeader className={last ? EDGE_ROOM : undefined} />
      <ChatSurface />
    </div>
  );
}

function useSurfacePanes() {
  const layout = useLayoutStore((s) => s.layout);
  const sessionId = useLayoutStore((s) => s.activeSessionId);

  const rowRef = useRef<HTMLDivElement>(null);
  const chatLit = layout.top.includes('chat');
  const workspaceLit = layout.top.includes('workspace');
  const narrow = useNarrowRow(rowRef);
  const single = narrow && chatLit && workspaceLit;
  const { selected, select } = useSurfaceSelection();
  useSurfaceIntents(select);
  const { phase, settle } = useWorkspaceSlide({ lit: workspaceLit, beside: chatLit && !narrow, sessionId });
  const beside = chatLit && !narrow && phase !== 'closed';
  const hideChat = single && selected === 'workspace';
  const workspaceFrac = layout.topFlex.workspace ?? 0.5;

  const hideWorkspace = single && selected === 'chat';
  useLayoutEffect(() => {
    surfaceNavigation.hidden = hideWorkspace ? 'workspace' : hideChat ? 'chat' : null;
    return () => {
      surfaceNavigation.hidden = null;
    };
  }, [hideChat, hideWorkspace]);
  return {
    rowRef,
    chatLit,
    single,
    select,
    phase,
    settle,
    beside,
    hideChat,
    hideWorkspace,
    workspaceFrac,
  };
}

function SurfaceHostImpl() {
  const { rowRef, chatLit, single, select, phase, settle, beside, hideChat, hideWorkspace, workspaceFrac } =
    useSurfacePanes();
  const setTopFrac = useLayoutStore((s) => s.setTopFrac);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const docked = useRightColumn((s) => s.fits && shownSide(s) != null);
  const edge = useRightColumn((s) => s.sides.length > 0) && !docked;
  const minChat = docked ? PANE_BESIDE_COLUMN : MIN_CHAT;
  const minWorkspace = docked ? PANE_BESIDE_COLUMN : MIN_WORKSPACE;
  const workspace = phase !== 'closed' && phase !== 'closing';
  const row = {
    '--mf-workspace-frac': workspaceFrac,
    '--mf-chat-min': `${minChat}px`,
    '--mf-workspace-min': `${minWorkspace}px`,
    '--mf-edge-room': edge ? '2.25rem' : '0px',
  } as CSSProperties;
  return (
    <VisiblePanes.Provider value={{ chat: chatLit && !hideChat, workspace: phase !== 'closed' && !hideWorkspace }}>
      <div data-testid="chat-thread-area" ref={setHost} className="relative flex min-w-0 flex-1 overflow-hidden">
        <div ref={rowRef} style={row} className="@container relative flex min-w-0 flex-1 overflow-hidden">
          {chatLit && <ChatPanel single={single} last={!beside} hidden={hideChat} select={select} />}
          {beside && (
            <SplitDivider
              label="Resize the workspace"
              testId="surf-divider-x"
              headers
              containerRef={rowRef}
              frac={1 - workspaceFrac}
              minLeft={minChat}
              minRight={minWorkspace}
              onGrab={settle}
              onFrac={setTopFrac}
            />
          )}
          <WorkspacePanel phase={phase} beside={beside} single={single} hidden={hideWorkspace} select={select} />
        </div>
        <RightColumn host={host} workspace={workspace} />
      </div>
    </VisiblePanes.Provider>
  );
}

// Memoized: SurfaceHost takes no props, so it (and the mounted surfaces beneath it)
// re-render only on their OWN store subscriptions (layout/theme), NOT every time the
// parent RuntimeBody re-renders on a sidebar-resize pixel or a session switch.
export const SurfaceHost = memo(SurfaceHostImpl);
