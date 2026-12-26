import { StateRow } from '@/features/shared/StateRow';
import { FadeLabel } from '@/components/ui/fade-label';
import { LaunchState } from './LaunchState';
import { useReopenWorkspaceTab } from './use-reopen-workspace-tab';
import { useRef, useState } from 'react';

import { CircleX, Eye, Globe, Plus, RotateCcw, Terminal } from 'lucide-react';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/hint';
import { workspaceFileActions } from '@/features/files/workspace-file-actions';

import type { LaunchConfigsState } from '@/features/run/use-launch-configs';
import {
  SET_UP_LAUNCH_ICON,
  SET_UP_LAUNCH_LABEL,
  useSetUpLaunchConfigs,
} from '@/features/run/use-set-up-launch-configs';
import { NO_PROJECT_LAUNCH_LABEL } from '@/features/session-panel/launch-view';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { cn } from '@/lib/utils';
import { emitSurfaceIntent } from '@/store/surface-intents';

const NOTICE = 'px-2.5 py-1';

interface LaunchItemsProps extends Pick<
  WorkspaceAddMenuProps,
  'projectId' | 'configs' | 'configsState' | 'configsFailure' | 'refetch' | 'scopeStatuses' | 'onLaunch'
> {
  paneId: string;
  onSetUp: () => void;
}

/** A menu row and not a button beside the text: the arrow keys reach only menu rows. */
function LaunchFailure({ paneId, reason, refetch }: { paneId: string; reason: string; refetch: () => void }) {
  return (
    <DropdownMenuItem
      data-testid={`workspace-pane-launch-retry-${paneId}`}
      onSelect={(event) => {
        event.preventDefault();
        refetch();
      }}
    >
      <CircleX className="text-fail!" />
      <FadeLabel className="max-w-60 flex-1 text-meta text-muted-foreground">
        <span className="text-fail">Couldn’t load</span> · {reason}
      </FadeLabel>
      Retry
    </DropdownMenuItem>
  );
}

function LaunchItems({ paneId, projectId, configs, configsState, scopeStatuses, onLaunch, ...rest }: LaunchItemsProps) {
  const { configsFailure, refetch, onSetUp } = rest;
  if (projectId == null)
    return (
      <div className={NOTICE}>
        <StateRow state="empty" message={NO_PROJECT_LAUNCH_LABEL} />
      </div>
    );
  if (configs.length === 0) {
    if (configsState === 'loading')
      return (
        <div className={NOTICE}>
          <StateRow state="loading" message="Loading launch configurations…" />
        </div>
      );
    if (configsState === 'failed')
      return <LaunchFailure paneId={paneId} reason={configsFailure ?? 'The worker didn’t answer'} refetch={refetch} />;
    return (
      <DropdownMenuItem data-testid={`workspace-pane-set-up-launch-${paneId}`} onSelect={onSetUp}>
        <SET_UP_LAUNCH_ICON />
        {SET_UP_LAUNCH_LABEL}
      </DropdownMenuItem>
    );
  }
  return configs.map((cfg) => {
    const status = scopeStatuses[cfg.name];

    return (
      <DropdownMenuItem
        className="group/launch"
        key={cfg.name}
        data-testid={`workspace-pane-launch-${cfg.name}-${paneId}`}
        onSelect={() => onLaunch(cfg)}
      >
        {cfg.preview ? <Eye /> : <Terminal />}
        <FadeLabel className="max-w-60 flex-1">{cfg.name}</FadeLabel>
        <LaunchState status={status} />
      </DropdownMenuItem>
    );
  });
}

interface WorkspaceAddMenuProps {
  /** Absent while nothing is open: the store creates the pane with its first tab. */
  paneId?: string;
  projectId?: string;
  configs: LaunchConfiguration[];
  configsState: LaunchConfigsState;
  configsFailure?: string;
  refetch: () => void;
  scopeStatuses: Record<string, LaunchProcessStatus>;
  onLaunch: (config: LaunchConfiguration) => void;
}

export function WorkspaceAddMenu({ paneId: pane, projectId, ...launch }: WorkspaceAddMenuProps) {
  const [open, setOpen] = useState(false);
  const setUp = useSetUpLaunchConfigs();
  // The closing menu hands focus back to its trigger, so what takes the focus itself waits for that.
  const onClosed = useRef<(() => void) | null>(null);
  const reopen = useReopenWorkspaceTab(pane);
  const paneId = pane ?? 'empty';
  const terminalChord = chordHint('workspace.new-terminal');
  const urlChord = chordHint('workspace.new-url-tab');

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      {/* `open` drives the pressed chrome, not `data-[state=open]`: Hint's
          TooltipTrigger asChild overwrites the child's data-state with the
          tooltip's own. */}
      <Hint label="Open a file, terminal, URL, or preview">
        <DropdownMenuTrigger asChild>
          <Button
            data-testid={`workspace-tab-strip-add-${paneId}`}
            aria-label="Open in workspace"
            variant="ghost"
            size="icon-xs"
            className={cn(
              'ml-1.5 size-7 shrink-0 rounded-md text-muted-foreground hover:bg-sidebar-accent',
              open && 'text-foreground',
            )}
          >
            <Plus className="size-4" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent
        data-testid={`workspace-add-menu-${paneId}`}
        className="w-auto min-w-62.5"
        aria-label="New tab"
        aria-labelledby={undefined}
        align="start"
        collisionPadding={8}
        onCloseAutoFocus={(event) => {
          const run = onClosed.current;
          if (!run) return;
          onClosed.current = null;
          event.preventDefault();
          run();
        }}
      >
        {workspaceFileActions(projectId).map(({ id, label, icon: Icon, run }) => (
          <DropdownMenuItem key={id} data-testid={`workspace-pane-${id}-${paneId}`} onSelect={() => void run()}>
            <Icon />
            {label}
            {id === 'search-files' && (
              <DropdownMenuShortcut aria-hidden>{chordHint('workspace.search-files')}</DropdownMenuShortcut>
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem
          data-testid={`workspace-pane-new-terminal-${paneId}`}
          onSelect={() => {
            onClosed.current = () => emitSurfaceIntent({ type: 'new-terminal', paneId: pane });
          }}
        >
          <Terminal />
          New terminal
          {terminalChord != null && <DropdownMenuShortcut>{terminalChord}</DropdownMenuShortcut>}
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid={`workspace-pane-open-url-${paneId}`}
          onSelect={() => {
            onClosed.current = () => emitSurfaceIntent({ type: 'open-url-tab', paneId: pane });
          }}
        >
          <Globe />
          Open URL…
          {urlChord != null && <DropdownMenuShortcut>{urlChord}</DropdownMenuShortcut>}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Launch configurations</DropdownMenuLabel>
        <LaunchItems
          paneId={paneId}
          projectId={projectId}
          {...launch}
          onSetUp={() => {
            onClosed.current = setUp;
          }}
        />
        {reopen && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-testid="workspace-pane-reopen" onSelect={reopen.run}>
              <RotateCcw />
              <FadeLabel className="max-w-60">{reopen.label}</FadeLabel>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
