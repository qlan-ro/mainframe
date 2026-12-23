import { CpuIcon, LockIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { DAEMON_STATUS, DaemonGlyph } from '@/features/daemon/daemon-status';
import { cn } from '@/lib/utils';
import { AccountRow, RowMenu } from './AccountRow';
import type { WorkerState } from './use-worker-states';

export interface WorkerActions {
  onRename: (d: DaemonMeta) => void;
  onRepair: (d: DaemonMeta) => void;
  onRemove: (d: DaemonMeta) => void;
  /** Present for workers whose AI providers this Mac can set up. */
  onProviders?: (d: DaemonMeta) => void;
}

interface WorkerRowProps extends WorkerActions {
  d: DaemonMeta;
  state: WorkerState;
}

function WorkerMenu({ d, onRename, onRepair, onRemove, onProviders }: Omit<WorkerRowProps, 'state'>) {
  const id = `worker-row-${d.id}`;
  if (d.kind !== 'remote') return null;
  return (
    <RowMenu testId={`${id}-menu`} about={d.label}>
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
          <CpuIcon />
          AI providers…
        </DropdownMenuItem>
      )}
      <DropdownMenuItem variant="destructive" data-testid={`${id}-remove`} onSelect={() => onRemove(d)}>
        <Trash2Icon />
        Remove…
      </DropdownMenuItem>
    </RowMenu>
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
  const { d, onRepair } = row;
  return (
    <AccountRow
      data-testid={`worker-row-${d.id}`}
      icon={<DaemonGlyph kind={d.kind} />}
      title={d.label}
      description={d.host}
    >
      {state === 'needs-repair' && (
        <Button variant="outline" size="xs" data-testid={`worker-row-${d.id}-pair`} onClick={() => onRepair(d)}>
          Pair again…
        </Button>
      )}
      <StateBadge state={state} />
      <WorkerMenu {...row} />
    </AccountRow>
  );
}
