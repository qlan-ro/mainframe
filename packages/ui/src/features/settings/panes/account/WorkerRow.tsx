import { useEffect } from 'react';
import { guardedLocalStorage } from '@/lib/guarded-storage';
import { CpuIcon, LockIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { DAEMON_STATUS, DaemonGlyph } from '@/features/daemon/daemon-status';

import { AccountRow, RowMenu } from './AccountRow';
import type { ProviderState } from './use-provider-states';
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
  /** Absent until they are known. */
  providers?: ProviderState;
  onCheck?: () => void;
}

function WorkerMenu({ d, onRename, onRepair, onRemove, onProviders }: Omit<WorkerRowProps, 'state' | 'providers'>) {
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

function WorkerStatus({ d, state, providers }: Pick<WorkerRowProps, 'd' | 'state' | 'providers'>) {
  const key = 'mf:worker-answer:' + d.id;
  useEffect(() => {
    if (state === 'connected' && d.kind === 'remote') guardedLocalStorage.setItem(key, String(Date.now()));
  }, [key, state, d.kind]);
  if (state === 'connected' && providers) return providers.fix ? providers.names : 'Connected · ' + providers.names;
  if (state !== 'unknown' && state !== 'unreachable') return DAEMON_STATUS[state].word;
  const last = Number(guardedLocalStorage.getItem(key));
  const status = state === 'unknown' ? 'Not checked' : 'Offline';
  if (!last || !Number.isFinite(last)) return status;
  const date = new Date(last).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return status + ' · Last answered ' + date;
}

export function WorkerRow({ state, providers, ...row }: WorkerRowProps) {
  const { d, onRepair } = row;
  return (
    <AccountRow
      data-testid={`worker-row-${d.id}`}
      icon={<DaemonGlyph kind={d.kind} />}
      title={d.label}
      description={
        <Hint label={d.host}>
          <span>
            <WorkerStatus d={d} state={state} providers={providers} />
          </span>
        </Hint>
      }
    >
      {row.onCheck && (state === 'unknown' || state === 'unreachable') && (
        <Button variant="outline" size="xs" data-testid={`worker-row-${d.id}-check`} onClick={row.onCheck}>
          Check again
        </Button>
      )}
      {state === 'needs-repair' && (
        <Button variant="outline" size="xs" data-testid={`worker-row-${d.id}-pair`} onClick={() => onRepair(d)}>
          Pair again…
        </Button>
      )}
      {state === 'connected' && providers?.fix && row.onProviders && (
        <Button variant="outline" size="xs" data-testid={'worker-fix-' + d.id} onClick={() => row.onProviders?.(d)}>
          {providers.fix}
        </Button>
      )}
      <WorkerMenu {...row} />
    </AccountRow>
  );
}
