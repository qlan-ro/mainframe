import { useWorkspaces } from '../../project-workers/use-workspaces';
import { isWorkspace } from '../../project-workers/workspace-access';
import { mfToast } from '@/lib/toast';
import { ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DaemonGlyph } from '@/features/daemon/daemon-status';
import { useDaemonRegistry, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { startRunOn } from './run-on-handoff';

export function RunOnPicker({ threadId }: { threadId: string }) {
  const workspaces = useWorkspaces(threadId);
  return useRemoteDaemons().length > 0 || workspaces.options.length ? (
    <RunOnMenu threadId={threadId} workspaces={workspaces} />
  ) : null;
}

function RunOnMenu({ threadId, workspaces }: { threadId: string; workspaces: ReturnType<typeof useWorkspaces> }) {
  const { daemons: personal, activeId, switchTo } = useDaemonRegistry();
  const port = useDaemonPort();
  const daemons = [...personal, ...workspaces.options];
  const active = daemons.find((d) => d.id === activeId);
  if (active == null) return null;

  const choose = (workerId: string) => {
    if (workerId === activeId) return;
    if (isWorkspace(activeId)) {
      void switchTo(workerId);
      return;
    }
    void startRunOn({
      threadId,
      port,
      workerId,
      switchToWorker: isWorkspace(workerId) ? workspaces.open : switchTo,
    }).catch((error: unknown) =>
      mfToast.error('Couldn’t switch worker', { description: error instanceof Error ? error.message : undefined }),
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="composer-run-on"
          aria-label={`Run on: ${active.label}`}
          className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-body hover:bg-sidebar-accent focus-visible:focus-line"
        >
          <DaemonGlyph kind={active.kind} className="size-3.5" />
          <span className="truncate" title={active.label}>
            {active.label}
          </span>
          <ChevronDown size={12} className="shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent data-testid="composer-run-on-menu" align="start" sideOffset={6} className="w-60">
        <DropdownMenuLabel className="text-muted-foreground">Run on</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={activeId} onValueChange={choose}>
          {daemons.map((d) => (
            <DropdownMenuRadioItem key={d.id} value={d.id} data-testid={`composer-run-on-${d.id}`}>
              <DaemonGlyph kind={d.kind} />
              <span className="min-w-0 flex-1 truncate" title={d.label}>
                {d.label}
              </span>
              {isWorkspace(d.id) && <span className="text-meta text-muted-foreground">Project</span>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
