import { useState } from 'react';
import { UnfinishedSetups } from '@/features/worker-setup/UnfinishedSetups';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUnfinishedSetups } from '@/features/worker-setup/setups';
import { isPersonalSsh, personalId } from '@/features/daemon/personal-worker';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { openWorkerSetup } from '@/features/worker-setup/view';
import { useHost } from '@/lib/host';
import { useProviderStates } from './use-provider-states';
import { useWorkerStates } from './use-worker-states';
import { WorkerDialogs, type WorkerDialog } from './WorkerDialogs';
import { WorkerRow } from './WorkerRow';

export function PersonalWorkers() {
  const overSsh = !!useHost().personalWorkers;
  const registry = useDaemonRegistry();
  const { activeId } = registry;
  const pending = useUnfinishedSetups();
  const daemons = registry.daemons.filter(
    (d) => !pending.some((s) => !s.project && s.workerId && personalId(s.workerId) === d.id),
  );
  const { stateOf, check } = useWorkerStates(daemons, activeId);
  const [dialog, setDialog] = useState<WorkerDialog | null>(null);
  // A worker out of use keeps what it said last, so a sign-in there has to be asked about again.
  const show = (next: WorkerDialog | null) => {
    const changed = dialog?.kind === 'providers' && !next ? daemons.find((d) => d.id === dialog.id) : undefined;
    setDialog(next);
    if (changed && changed.id !== activeId) void check(changed);
  };
  const providers = useProviderStates(
    daemons.filter((d) => stateOf(d) === 'connected'),
    dialog !== null,
  );

  return (
    <section aria-labelledby="personal-workers" className="flex flex-col gap-1 border-t border-border py-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="personal-workers" className="text-label font-medium text-muted-foreground">
            Personal workers
          </h3>
          <p className="mt-0.5 text-meta text-muted-foreground">
            Computers your sessions can run on. Only you can use them.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          data-testid="worker-add"
          onClick={() => openWorkerSetup({ background: true })}
        >
          <Plus />
          Add worker…
        </Button>
      </div>
      <div>
        {daemons.map((d) => (
          <WorkerRow
            key={d.id}
            d={d}
            state={stateOf(d)}
            onCheck={d.kind === 'remote' && d.id !== activeId ? () => void check(d) : undefined}
            providers={providers[d.id]}
            onRename={(target) => setDialog({ kind: 'rename', target })}
            onRemove={(target) => setDialog({ kind: 'remove', target })}
            onRepair={(repair) => setDialog({ kind: isPersonalSsh(repair.id) ? 'ssh' : 'pair', repair })}
            onProviders={overSsh && isPersonalSsh(d.id) ? () => setDialog({ kind: 'providers', id: d.id }) : undefined}
          />
        ))}
        <UnfinishedSetups />
      </div>
      <WorkerDialogs registry={registry} dialog={dialog} show={show} />
    </section>
  );
}
