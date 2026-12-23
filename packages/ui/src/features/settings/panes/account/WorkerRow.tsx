import { EllipsisIcon, LockIcon, MessagesSquareIcon, PencilIcon, SparklesIcon, Trash2Icon } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DAEMON_STATUS, DaemonGlyph } from '@/features/daemon/daemon-status';
import { cn } from '@/lib/utils';
import { AccountRow } from './AccountRow';
import type { WorkerState } from './use-worker-states';

export interface WorkerActions {
  /** The sidebar lists one worker's sessions at a time; this picks which. */
  onShow: (d: DaemonMeta) => void;
  onRename: (d: DaemonMeta) => void;
  onRepair: (d: DaemonMeta) => void;
  onRemove: (d: DaemonMeta) => void;
  /** Present for workers whose AI providers this Mac can set up. */
  onProviders?: (d: DaemonMeta) => void;
}

interface WorkerRowProps extends WorkerActions {
  d: DaemonMeta;
  state: WorkerState;
  shown: boolean;
  /** Says which worker the sidebar shows; noise while there is only one. */
  several: boolean;
}

function RowMenu({ d, shown, onShow, onRename, onRepair, onRemove, onProviders }: Omit<WorkerRowProps, 'state'>) {
  const id = `worker-row-${d.id}`;
  const remote = d.kind === 'remote';
  if (!remote && shown) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          data-testid={`${id}-menu`}
          aria-label={`Actions for ${d.label}`}
          className="absolute top-1/2 -right-6 -translate-y-1/2 text-muted-foreground opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
        >
          <EllipsisIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {!shown && (
          <DropdownMenuItem data-testid={`${id}-show`} onSelect={() => onShow(d)}>
            <MessagesSquareIcon />
            Show its sessions
          </DropdownMenuItem>
        )}
        {remote && (
          <>
            <DropdownMenuItem data-testid={`${id}-rename`} onSelect={() => onRename(d)}>
              <PencilIcon />
              Rename…
            </DropdownMenuItem>
            <DropdownMenuItem data-testid={`${id}-repair`} onSelect={() => onRepair(d)}>
              <LockIcon />
              Pair again…
            </DropdownMenuItem>
            {onProviders && (
              <DropdownMenuItem data-testid={`${id}-providers`} onSelect={() => onProviders(d)}>
                <SparklesIcon />
                AI providers…
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" data-testid={`${id}-remove`} onSelect={() => onRemove(d)}>
              <Trash2Icon />
              Remove…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StateBadge({ state }: { state: WorkerState }) {
  if (state === 'unknown') return null;
  const { word, wordClass } = DAEMON_STATUS[state];
  return (
    <Badge variant="secondary" className={cn(wordClass)}>
      {word}
    </Badge>
  );
}

export function WorkerRow({ state, ...row }: WorkerRowProps) {
  const { d, shown, several, onRepair } = row;
  const about = [d.host, several && shown && 'Its sessions show in the sidebar'].filter(Boolean).join(' · ');
  return (
    <AccountRow
      data-testid={`worker-row-${d.id}`}
      icon={<DaemonGlyph kind={d.kind} />}
      title={d.label}
      description={about}
    >
      {state === 'needs-repair' && (
        <Button variant="outline" size="xs" data-testid={`worker-row-${d.id}-pair`} onClick={() => onRepair(d)}>
          Pair again…
        </Button>
      )}
      <StateBadge state={state} />
      <RowMenu {...row} />
    </AccountRow>
  );
}
