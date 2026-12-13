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
 *   workspace-pane-launch-<config>-<paneId> — a launch configuration
 * `<paneId>` reads `empty` while the workspace has no pane yet.
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Eye, Globe, Plus, Terminal } from 'lucide-react';
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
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
import { chordHint } from '@/features/shortcuts/chord-hint';
import { cn } from '@/lib/utils';
import { emitSurfaceIntent } from '@/store/surface-intents';

/** A row's trailing kind hint ("preview" / "process") — not a keyboard
 *  shortcut, so it stays a plain mono span rather than DropdownMenuShortcut. */
function RowHint({ children }: { children: ReactNode }) {
  return <span className="shrink-0 font-mono text-xs font-normal text-ink-secondary">{children}</span>;
}

interface WorkspaceAddMenuProps {
  /** Absent while nothing is open: the store creates the pane with its first tab. */
  paneId?: string;
  projectId?: string;
  configs: LaunchConfiguration[];
  onLaunch: (config: LaunchConfiguration) => void;
  onOpenUrl: () => void;
}

export function WorkspaceAddMenu({ paneId: pane, projectId, configs, onLaunch, onOpenUrl }: WorkspaceAddMenuProps) {
  const [open, setOpen] = useState(false);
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
        {configs.length === 0 ? (
          <div className="px-2.5 py-4 text-center text-meta/[1.45] text-muted-foreground">No launch configs found.</div>
        ) : (
          configs.map((cfg) => (
            <DropdownMenuItem
              key={cfg.name}
              data-testid={`workspace-pane-launch-${cfg.name}-${paneId}`}
              onSelect={() => onLaunch(cfg)}
            >
              {cfg.preview ? <Eye /> : <Terminal />}
              <span className="min-w-0 flex-1 truncate">{cfg.name}</span>
              <RowHint>{cfg.preview ? 'preview' : 'process'}</RowHint>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
