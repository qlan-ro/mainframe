import { WorkspaceMoreTabs } from './WorkspaceMoreTabs';
import { useEffect, useRef, useState } from 'react';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useLaunchActions } from '@/features/run/use-launch-actions';
import { keepFocusOnTabPress, onTabListKeyDown } from './tab-shape';
import { WorkspaceAddMenu } from './WorkspaceAddMenu';
import { WorkspaceTabPill } from './WorkspaceTabPill';
import { ConversationMenuSlot } from '@/features/workspace-chat/ConversationMenu';
import type { RunPane } from '@/store/run-pane';

/** Closing the last tab collapses the workspace and its `+`; the toggle that reopens it stays. */
const workspaceToggle = () => document.querySelector<HTMLElement>('[data-tut="workspace"]');

function useFittingTabs(pane: RunPane | null) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(Infinity);
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width) setWidth(entry.contentRect.width);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [pane?.id]);
  const tabs = pane?.tabs ?? [];
  const count = tabs.length * 108 <= width - 36 ? tabs.length : Math.max(1, Math.floor((width - 132) / 108));
  const shown = tabs.slice(0, count);
  const active = tabs.find((t) => t.id === pane?.active);
  if (active && !shown.includes(active)) shown[count - 1] = active;
  return { rowRef, shown, hidden: tabs.filter((t) => !shown.includes(t)) };
}

export function WorkspaceTabs({ pane }: { pane: RunPane | null }) {
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const port = useDaemonPort();
  const { configs, configsState, configsFailure, refetch, scopeStatuses, handleActivate, handleStop } =
    useLaunchActions(port, projectId, chatId, draftFolder);

  const { rowRef, shown, hidden } = useFittingTabs(pane);
  if (!pane) return null;
  return (
    <div ref={rowRef} data-workspace-pane={pane.id} className="flex h-full min-w-0 flex-1 items-center">
      <div
        data-testid={`workspace-tab-strip-${pane.id}`}
        data-no-drag
        data-scrollbar="none"
        role="tablist"
        aria-label="Workspace tabs"
        onMouseDown={keepFocusOnTabPress}
        onKeyDown={(event) => onTabListKeyDown(event, workspaceToggle)}
        className="group/tabs flex h-full min-w-0 flex-initial items-center gap-1 overflow-hidden"
      >
        {shown.map((t) => (
          <WorkspaceTabPill
            key={t.id}
            pane={pane}
            tab={t}
            configs={configs}
            scopeStatuses={scopeStatuses}
            onStop={handleStop}
          />
        ))}
      </div>
      <WorkspaceMoreTabs tabs={hidden} paneId={pane.id} statuses={scopeStatuses} />
      <WorkspaceAddMenu
        projectId={projectId}
        paneId={pane?.id}
        configs={configs}
        configsState={configsState}
        configsFailure={configsFailure}
        refetch={refetch}
        scopeStatuses={scopeStatuses}
        onLaunch={handleActivate}
      />
      <span className="min-w-0 flex-1" />
      {pane.active && <ConversationMenuSlot tabId={pane.active} />}
    </div>
  );
}
