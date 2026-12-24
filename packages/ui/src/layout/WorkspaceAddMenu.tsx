/**
 * WorkspaceAddMenu — the tabs' `+`: one native DropdownMenu covering everything
 * the merged surface can open (a file, a terminal, a URL, a launch config).
 *
 * data-testid:
 *   workspace-tab-strip-add-<paneId>        — the trigger
 *   workspace-add-menu-<paneId>             — the content
 *   workspace-pane-open-file-<paneId>       — Open file…
 *   workspace-pane-new-terminal-<paneId>    — New terminal
 *   workspace-pane-open-url-<paneId>        — URL… (swaps in the inline entry)
 *   workspace-pane-launch-<config>-<paneId> — a launch configuration: starts it, or opens a live one's console
 *   workspace-pane-set-up-launch-<paneId>   — Set up launch configurations, when the project has none
 * `<paneId>` reads `empty` while the workspace has no pane yet.
 */
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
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
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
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

/** A row's trailing kind hint ("preview" / "process") — not a keyboard
 *  shortcut, so it stays a plain mono span rather than DropdownMenuShortcut. */
function RowHint({ live, children }: { live: boolean; children: ReactNode }) {
  return (
    <span className={cn('shrink-0 font-mono text-xs font-normal', live ? 'text-live' : 'text-ink-secondary')}>
      {children}
    </span>
  );
}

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
    const live = isLaunchStatusLive(status);
    return (
      <DropdownMenuItem
        key={cfg.name}
        data-testid={`workspace-pane-launch-${cfg.name}-${paneId}`}
        onSelect={() => onLaunch(cfg)}
      >
        {cfg.preview ? <Eye /> : <Terminal />}
        <span className="min-w-0 flex-1 truncate">{cfg.name}</span>
        <RowHint live={live}>{live ? status : cfg.preview ? 'preview' : 'process'}</RowHint>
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
  onOpenUrl: () => void;
}

export function WorkspaceAddMenu({ paneId: pane, projectId, onOpenUrl, ...launch }: WorkspaceAddMenuProps) {
  const [open, setOpen] = useState(false);
  const setUp = useSetUpLaunchConfigs();
  // The closing menu hands focus back to its trigger; the composer takes it after that.
  const setUpOnClose = useRef(false);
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
          if (!setUpOnClose.current) return;
          setUpOnClose.current = false;
          event.preventDefault();
          setUp();
        }}
      >
        {workspaceFileActions(projectId).map(({ id, label, icon: Icon, run }) => (
          <DropdownMenuItem key={id} data-testid={`workspace-pane-${id}-${paneId}`} onSelect={() => void run()}>
            <Icon />
            <span className="min-w-0 flex-1 truncate">{label}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem
          data-testid={`workspace-pane-new-terminal-${paneId}`}
          onSelect={() => emitSurfaceIntent({ type: 'new-terminal', paneId: pane })}
        >
          <Terminal />
          <span className="min-w-0 flex-1 truncate">New terminal</span>
          {terminalChord != null && <DropdownMenuShortcut>{terminalChord}</DropdownMenuShortcut>}
        </DropdownMenuItem>
        <DropdownMenuItem data-testid={`workspace-pane-open-url-${paneId}`} onSelect={onOpenUrl}>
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
            setUpOnClose.current = true;
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
