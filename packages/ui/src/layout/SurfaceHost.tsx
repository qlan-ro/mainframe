import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ChatSurface } from '@/features/sessions/new-thread/ChatSurface';
import { SurfaceHeaderContext } from './surface-header-context';
import { useLayoutStore, type SurfaceId } from '@/store/layout';
import { emitSurfaceIntent, onSurfaceIntent } from '@/store/surface-intents';
import { subscribeToFileIntents } from '@/store/intent-subscriber';
import { subscribeToTerminalIntents } from '@/store/terminal-intent-subscriber';
import { subscribeToUrlTabIntents } from '@/store/url-tab-intent-subscriber';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { cn } from '@/lib/utils';
import { SurfDivider } from './SurfDivider';
import { useWorkspaceSlide, type SlidePhase } from './use-workspace-slide';
import { WorkspaceSurface } from './surfaces/WorkspaceSurface';

import { ChatColumnHeader } from '@/features/chat/thread/ChatColumnHeader';
import { ShowSidebar } from './TitleBar';
import { TitleBarActions } from './TitleBarActions';
import { TitleBarWorkspace } from './TitleBarWorkspace';

const PANEL_LAYOUT = 'flex flex-col overflow-hidden bg-background';

const MIN_CHAT = 320;
const MIN_WORKSPACE = 320;
const SPLIT_MIN_WIDTH = MIN_CHAT + MIN_WORKSPACE + 1;
const PANEL_WIDTH = 'w-[max(320px,min(var(--mf-workspace-frac)*100cqw-1px,100cqw-321px))]';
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
function useSurfaceIntents(select: (surface: SurfaceId) => void, single: boolean) {
  const toggleSurface = useLayoutStore((s) => s.toggleSurface);

  useEffect(() => {
    return onSurfaceIntent((intent) => {
      if (intent.type !== 'activate-surface') return;
      select(intent.surface);
      const state = useLayoutStore.getState();
      if (!state.layout.top.includes(intent.surface)) state.toggleSurface(intent.surface);
    });
  }, [select]);
  // open-file / reveal-file: opens tabs + lights the workspace.
  useEffect(() => subscribeToFileIntents(), []);
  // new-terminal: resolves cwd, creates PTY+xterm, adds a tab.
  useEffect(() => subscribeToTerminalIntents(), []);
  // open-url-tab: normalizes the URL and adds the tab.
  useEffect(() => subscribeToUrlTabIntents(), []);

  // These TOGGLE their surface — the `activate-surface` intent only lights an
  // inactive one, so routing them through it would silently drop the "press
  // again to hide" half of the shipped behavior.
  useShortcutAction('workspace.toggle-chat', () => (single ? select('chat') : toggleSurface('chat')));
  useShortcutAction('workspace.toggle-workspace', () => (single ? select('workspace') : toggleSurface('workspace')));
  // Goes through the intent rather than calling the terminal store: the
  // subscriber resolves the cwd, spawns the PTY and lights the surface, so the
  // chord and the picker row can never diverge.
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
          className="@container/trailing flex h-12 shrink-0 items-center border-b border-(--pane-line) pr-1"
        >
          {!beside && <ShowSidebar />}
          <TitleBarWorkspace />
          <span className="mx-1 h-4 border-l" />
          {!hidden && !leaving && <TitleBarActions />}
        </header>
        <WorkspaceSurface leaving={leaving} visible={!hidden} />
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
  actions,
  single,
  hidden,
  select,
}: {
  actions: boolean;
  single: boolean;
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
      <ChatColumnHeader actions={actions} />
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
  useSurfaceIntents(select, single);
  const { phase, settle } = useWorkspaceSlide({ lit: workspaceLit, beside: chatLit && !narrow, sessionId });
  const beside = chatLit && !narrow && phase !== 'closed';
  const hideChat = single && selected === 'workspace';
  const workspaceFrac = layout.topFlex.workspace ?? 0.5;

  const visible = single ? selected : chatLit ? 'chat' : 'workspace';
  const hideWorkspace = single && selected === 'chat';
  const chatActions = !hideChat && (!workspaceLit || hideWorkspace);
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
    chatActions,
    header: narrow ? { visible, select } : null,
  };
}

function SurfaceHostImpl() {
  const {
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
    chatActions,
    header,
  } = useSurfacePanes();
  const setTopFrac = useLayoutStore((s) => s.setTopFrac);
  return (
    <SurfaceHeaderContext.Provider value={header}>
      <div data-testid="chat-thread-area" className="flex flex-1 flex-col overflow-hidden">
        <div
          ref={rowRef}
          style={{ '--mf-workspace-frac': workspaceFrac } as React.CSSProperties}
          className="@container relative flex min-h-0 flex-1 overflow-hidden"
        >
          {chatLit && <ChatPanel actions={chatActions} single={single} hidden={hideChat} select={select} />}
          {beside && (
            <SurfDivider
              containerRef={rowRef}
              frac={1 - workspaceFrac}
              minLeft={MIN_CHAT}
              minRight={MIN_WORKSPACE}
              onGrab={settle}
              onFrac={setTopFrac}
            />
          )}
          <WorkspacePanel phase={phase} beside={beside} single={single} hidden={hideWorkspace} select={select} />
        </div>
      </div>
    </SurfaceHeaderContext.Provider>
  );
}

// Memoized: SurfaceHost takes no props, so it (and the mounted surfaces beneath it)
// re-render only on their OWN store subscriptions (layout/theme), NOT every time the
// parent RuntimeBody re-renders on a sidebar-resize pixel or a session switch.
export const SurfaceHost = memo(SurfaceHostImpl);
