import { replaceWorkerDefaults } from '@/features/projects/placement/placement-store';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { AddRemoteDialog } from '@/features/daemon/AddRemoteDialog';
import { DaemonSmallDialog } from '@/features/daemon/DaemonSmallDialog';
import { nativeMessage } from '@/features/daemon/personal-worker';
import { PersonalWorkerDialog } from '@/features/daemon/PersonalWorkerDialog';
import { endTrial } from '@/features/worker-setup/ready';
import type { UseDaemonRegistryResult } from '@/features/daemon/use-daemon-registry';
import { WorkerProvidersDialog } from '@/features/daemon/WorkerProvidersDialog';
import { mfToast } from '@/lib/toast';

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

function reportFailure(action: 'rename' | 'remove', worker: DaemonMeta, error: unknown) {
  mfToast.error(`Couldn’t ${action} ${worker.label}`, {
    description: nativeMessage(error, 'Check this computer’s free disk space and try again.'),
  });
}

export function WorkerDialogs({ registry, dialog, show }: WorkerDialogsProps) {
  const close = () => show(null);
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'ssh':
      return <PersonalWorkerDialog registry={registry} repair={dialog.repair} close={close} />;
    case 'pair':
      return <AddRemoteDialog mode="repair" target={dialog.repair} onClose={close} />;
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
            const { kind, target } = dialog;
            const failed = (error: unknown) => reportFailure(kind, target, error);
            if (kind === 'remove')
              registry
                .remove(target.id)
                .then(() => {
                  endTrial(target.id);
                  if (label) replaceWorkerDefaults(target.id, label);
                })
                .catch(failed);
            else if (label != null) registry.rename(target.id, label).catch(failed);
            close();
          }}
        />
      );
  }
}
