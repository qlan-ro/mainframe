import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useWorkerStates } from './use-worker-states';
import { WorkerDialogs, type WorkerDialog } from './WorkerDialogs';
import { WorkerRow } from './WorkerRow';

export function PersonalWorkers() {
  const overSsh = !!useHost().personalWorkers;
  const registry = useDaemonRegistry();
  const { daemons, activeId, switchTo } = registry;
  const stateOf = useWorkerStates(daemons, activeId);
  const [dialog, setDialog] = useState<WorkerDialog | null>(null);

  const show = (d: DaemonMeta) =>
    void switchTo(d.id).catch((error: unknown) =>
      mfToast.error(`Couldn’t connect to ${d.label}`, {
        description: error instanceof Error ? error.message : undefined,
      }),
    );

  return (
    <section aria-labelledby="personal-workers" className="flex flex-col gap-1 border-t border-border py-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 id="personal-workers" className="text-sm font-semibold text-foreground">
          Personal workers
        </h3>
        <span className="text-meta text-muted-foreground">Only you can use them, in any project</span>
        <Button
          size="sm"
          className="ml-auto"
          data-testid="worker-add"
          onClick={() => setDialog({ kind: overSsh ? 'ssh' : 'pair' })}
        >
          <Plus />
          Add personal worker…
        </Button>
      </div>
      <div>
        {daemons.map((d) => (
          <WorkerRow
            key={d.id}
            d={d}
            state={stateOf(d)}
            shown={d.id === activeId}
            several={daemons.length > 1}
            onShow={show}
            onRename={(target) => setDialog({ kind: 'rename', target })}
            onRemove={(target) => setDialog({ kind: 'remove', target })}
            onRepair={(repair) => setDialog({ kind: isPersonalSsh(repair.id) ? 'ssh' : 'pair', repair })}
            onProviders={overSsh && isPersonalSsh(d.id) ? () => setDialog({ kind: 'providers', id: d.id }) : undefined}
          />
        ))}
      </div>
      <WorkerDialogs registry={registry} dialog={dialog} show={setDialog} />
    </section>
  );
}
