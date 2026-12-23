import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { AddRemoteDialog } from '@/features/daemon/AddRemoteDialog';
import { DaemonSmallDialog } from '@/features/daemon/DaemonSmallDialog';
import { PersonalWorkerDialog } from '@/features/daemon/PersonalWorkerDialog';
import type { UseDaemonRegistryResult } from '@/features/daemon/use-daemon-registry';
import { WorkerProvidersDialog } from '@/features/daemon/WorkerProvidersDialog';

/** The dialog on screen, always about one worker. New ones are added in `features/worker-setup`. */
export type WorkerDialog =
  | { kind: 'ssh' | 'pair'; repair: DaemonMeta }
  | { kind: 'providers'; id: string }
  | { kind: 'rename' | 'remove'; target: DaemonMeta };

interface WorkerDialogsProps {
  registry: UseDaemonRegistryResult;
  dialog: WorkerDialog | null;
  show: (dialog: WorkerDialog | null) => void;
}

export function WorkerDialogs({ registry, dialog, show }: WorkerDialogsProps) {
  const close = () => show(null);
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'ssh':
      return <PersonalWorkerDialog registry={registry} repair={dialog.repair} close={close} />;
    case 'pair':
      // onDone stays a no-op: the dialog closes itself once its "Paired" notice has been readable.
      return <AddRemoteDialog open mode="repair" target={dialog.repair} onClose={close} onDone={() => undefined} />;
    case 'providers': {
      const worker = registry.daemons.find((d) => d.id === dialog.id);
      return worker ? <WorkerProvidersDialog worker={worker} close={close} /> : null;
    }
    default:
      return (
        <DaemonSmallDialog
          kind={dialog.kind}
          target={dialog.target}
          onClose={close}
          onConfirm={(label) => {
            if (dialog.kind === 'remove') void registry.remove(dialog.target.id);
            else if (label != null) void registry.rename(dialog.target.id, label);
            close();
          }}
        />
      );
  }
}
