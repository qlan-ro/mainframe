import { useState } from 'react';
import { CpuIcon, LockIcon, PencilIcon, RefreshCwIcon, Trash2Icon, XIcon } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { DaemonGlyph } from '@/features/daemon/daemon-status';
import { endTrial, useReadySetup } from '@/features/worker-setup/ready';
import { providerNames } from '@/features/worker-setup/step-text';
import { tryWorker } from '@/features/worker-setup/try-worker';
import { mfToast } from '@/lib/toast';
import { AccountRow, RowMenu } from './AccountRow';
import type { ProviderState } from './use-provider-states';
import type { WorkerState } from './use-worker-states';
import { rememberedProviders, useRememberAnswer, WorkerStatus } from './WorkerStatus';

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

type RowActions = Omit<WorkerRowProps, 'state' | 'providers'>;
type FixProps = RowActions & {
  state: WorkerState;
  known?: ProviderState;
  trial?: { opening: boolean; start: () => void };
};
type MenuProps = RowActions & { recheck: boolean; endTrial?: () => void };

function WorkerMenu({ d, onCheck, onRename, onRepair, onRemove, onProviders, recheck, endTrial }: MenuProps) {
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
      {recheck && onCheck && (
        <DropdownMenuItem data-testid={`${id}-check`} onSelect={onCheck}>
          <RefreshCwIcon />
          Check again
        </DropdownMenuItem>
      )}
      {endTrial && (
        <DropdownMenuItem data-testid={`${id}-end-trial`} onSelect={endTrial}>
          <XIcon />
          Hide “Try it”
        </DropdownMenuItem>
      )}
      <DropdownMenuItem variant="destructive" data-testid={`${id}-remove`} onSelect={() => onRemove(d)}>
        <Trash2Icon />
        Remove…
      </DropdownMenuItem>
    </RowMenu>
  );
}

function Fix({ d, state, onCheck, onRepair, onProviders, known, trial }: FixProps) {
  const id = `worker-row-${d.id}`;
  if (state === 'needs-repair')
    return (
      <Button variant="outline" size="xs" data-testid={id + '-pair'} onClick={() => onRepair(d)}>
        Pair again…
      </Button>
    );
  if (onCheck && (state === 'unreachable' || (state === 'unknown' && !known)))
    return (
      <Button variant="outline" size="xs" data-testid={id + '-check'} onClick={onCheck}>
        Check again
      </Button>
    );
  if (state !== 'connected' && state !== 'unknown') return null;
  if (known?.fix && onProviders)
    return (
      <Button variant="outline" size="xs" data-testid={'worker-fix-' + d.id} onClick={() => onProviders(d)}>
        {known.fix}…
      </Button>
    );
  if (!trial) return null;
  return (
    <Button variant="outline" size="xs" data-testid={'worker-try-' + d.id} busy={trial.opening} onClick={trial.start}>
      Try it
    </Button>
  );
}

function useTrial(d: DaemonMeta) {
  const setup = useReadySetup(d.id);
  const { switchTo } = useActiveDaemon();
  const [opening, setOpening] = useState(false);
  if (!setup) return undefined;
  async function start() {
    if (!setup) return;
    setOpening(true);
    try {
      await tryWorker(setup, switchTo);
    } catch (error) {
      mfToast.error(`Couldn’t open ${d.label}`, { description: error instanceof Error ? error.message : undefined });
    }
    setOpening(false);
  }
  return { opening, start: () => void start(), end: () => endTrial(d.id), names: providerNames(setup.providers) };
}

export function WorkerRow({ state, providers, ...row }: WorkerRowProps) {
  const { d } = row;
  const trial = useTrial(d);
  useRememberAnswer(d, state, providers);
  const known = providers ?? (state === 'unknown' ? rememberedProviders(d) : undefined);
  const shown = known ?? (trial && { names: trial.names });
  return (
    <AccountRow
      data-testid={`worker-row-${d.id}`}
      icon={<DaemonGlyph kind={d.kind} />}
      title={d.label}
      description={
        <Hint label={d.host}>
          <span>
            <WorkerStatus d={d} state={state} providers={shown} ready={!!trial} />
          </span>
        </Hint>
      }
    >
      <Fix {...row} state={state} known={shown} trial={trial} />
      <WorkerMenu {...row} recheck={state === 'unknown' && !!shown} endTrial={trial?.end} />
    </AccountRow>
  );
}
