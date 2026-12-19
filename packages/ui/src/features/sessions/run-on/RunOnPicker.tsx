/**
 * Run on, beside the project above a new draft: This Mac or a paired personal
 * worker. Choosing one opens this draft there; chats that already started
 * stay where they are.
 */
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
  return useRemoteDaemons().length > 0 ? <RunOnMenu threadId={threadId} /> : null;
}

function RunOnMenu({ threadId }: { threadId: string }) {
  const { daemons, activeId, switchTo } = useDaemonRegistry();
  const port = useDaemonPort();
  const active = daemons.find((d) => d.id === activeId);
  if (active == null) return null;

  const choose = (workerId: string) => {
    if (workerId === activeId) return;
    void startRunOn({ threadId, port, workerId, switchToWorker: switchTo }).catch((error: unknown) =>
      console.warn('[run-on] switch failed', { error }),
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
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
