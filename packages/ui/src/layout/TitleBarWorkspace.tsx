import { useLayoutStore } from '@/store/layout';
import { SurfaceRail } from './SurfaceRail';
import { useScopedRun } from './surfaces/use-scoped-run';
import { WorkspaceTabs } from './WorkspaceTabs';

/** The workspace's header: the first pane's tabs, the `+`, then the button that hides the chat. */
export function TitleBarWorkspace() {
  const { run } = useScopedRun();
  const sessionId = useLayoutStore((s) => s.activeSessionId);
  const pane = run?.panes[0] ?? null;
  return (
    <div
      data-testid="title-bar-workspace"
      className="flex h-full min-w-0 flex-1 items-center pl-2 @max-[36rem]/trailing:pl-1"
    >
      <WorkspaceTabs key={pane?.id ?? `empty:${sessionId}`} pane={pane} />
      {/* Plain div under the drag region: the empty part of the segment drags the window. */}
      <div className={pane ? 'h-full min-w-3 @max-[23rem]/trailing:min-w-0' : 'flex-1'} />
      <SurfaceRail id="chat" />
    </div>
  );
}
