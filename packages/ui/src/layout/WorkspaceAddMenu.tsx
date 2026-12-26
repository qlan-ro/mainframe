import { LaunchState } from './LaunchState';
import { useReopenWorkspaceTab } from './use-reopen-workspace-tab';
import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';

import { Eye, Globe, Plus, Terminal } from 'lucide-react';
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

const NOTICE = 'px-2.5 py-4 text-center text-meta/[1.45] text-muted-foreground';

interface LaunchItemsProps extends Pick<
  WorkspaceAddMenuProps,
  'projectId' | 'configs' | 'configsState' | 'scopeStatuses' | 'onLaunch'
> {
  paneId: string;
  onSetUp: () => void;
}

function LaunchItems({ paneId, projectId, configs, configsState, scopeStatuses, onLaunch, onSetUp }: LaunchItemsProps) {
  if (projectId == null) return <div className={NOTICE}>{NO_PROJECT_LAUNCH_LABEL}</div>;
  if (configs.length === 0) {
    if (configsState === 'loading') return <div className={NOTICE}>Loading launch configurations…</div>;
    if (configsState === 'failed') return <div className={NOTICE}>Couldn’t load launch configurations.</div>;
    return (
      <DropdownMenuItem data-testid={`workspace-pane-set-up-launch-${paneId}`} onSelect={onSetUp}>
        <SET_UP_LAUNCH_ICON />
        <span className="min-w-0 flex-1 truncate">{SET_UP_LAUNCH_LABEL}</span>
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
        <span className="min-w-0 flex-1 truncate">{cfg.name}</span>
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
            <span className="min-w-0 flex-1 truncate">{label}</span>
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
          <span className="min-w-0 flex-1 truncate">New terminal</span>
          {terminalChord != null && <DropdownMenuShortcut>{terminalChord}</DropdownMenuShortcut>}
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid={`workspace-pane-open-url-${paneId}`}
          onSelect={() => {
            onClosed.current = () => emitSurfaceIntent({ type: 'open-url-tab', paneId: pane });
          }}
        >
          <Globe />
          <span className="min-w-0 flex-1 truncate">URL…</span>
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
              <span className="max-w-60 truncate">{reopen.label}</span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
