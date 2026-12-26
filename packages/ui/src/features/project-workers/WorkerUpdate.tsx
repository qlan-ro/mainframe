import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { mfToast } from '@/lib/toast';
import { nativeMessage } from '../daemon/personal-worker';
import { updateWorker } from './worker-update';

interface UpdateDialogProps {
  worker: CloudWorker;
  anchor: HTMLElement;
  installId: string;
  close: () => void;
  updated: () => void;
}

export function UpdateDialog({ worker, anchor, installId, close, updated }: UpdateDialogProps) {
  async function update() {
    try {
      await updateWorker(installId);
    } catch (err) {
      throw new Error(nativeMessage(err, 'Couldn’t update this worker. Try again.'));
    }
  }
  return (
    <ConfirmDialog
      open
      destructive
      anchor={anchor}
      title="Update worker?"
      name={worker.name}
      body="Running work on this worker stops, for your teammates too. Sessions and files stay."
      action={update}
      confirmLabel="Update worker"
      pendingLabel="Updating…"
      testid="project-workers-update"
      onConfirm={() => {
        mfToast.success(`${worker.name} is up to date`);
        close();
        updated();
      }}
      onCancel={close}
    />
  );
}
