import { useState } from 'react';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { mfToast } from '@/lib/toast';
import { nativeMessage } from '../daemon/personal-worker';
import { updateWorker } from './worker-update';

interface UpdateDialogProps {
  worker: CloudWorker;
  installId: string;
  close: () => void;
  updated: () => void;
}

function useUpdate({ worker, installId, close, updated }: UpdateDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function update() {
    setBusy(true);
    setError(undefined);
    try {
      await updateWorker(installId);
      mfToast.success(`${worker.name} is up to date`);
      close();
      updated();
    } catch (err) {
      setError(nativeMessage(err, 'Couldn’t update this worker. Try again.'));
      setBusy(false);
    }
  }
  return { busy, error, update };
}

export function UpdateDialog(props: UpdateDialogProps) {
  const { worker, close } = props;
  const { busy, error, update } = useUpdate(props);
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && close()}>
      <AlertDialogContent className="wrap-anywhere" data-testid="project-workers-update-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Update {worker.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Running work on this worker stops, for your teammates too. Sessions and files stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-fail">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} data-testid="project-workers-update-cancel">
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            data-testid="project-workers-update-confirm"
            onClick={(event) => {
              event.preventDefault();
              void update();
            }}
          >
            {busy ? 'Updating…' : 'Update worker'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
