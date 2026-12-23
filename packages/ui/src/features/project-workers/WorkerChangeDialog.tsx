import { useState } from 'react';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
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
import { saveWorkerChange, workerChangeError, type WorkerChange, type WorkerView } from './worker-state';

interface WorkerChangeDialogProps {
  api: CloudWorkersApi;
  change: WorkerChange;
  onClose: () => void;
  onRestoreFocus: () => void;
  onSaved: (worker: CloudWorker) => void;
  onInvalidated: (view: WorkerView) => void;
}

function useWorkerConfirmation({ api, change, onSaved, onInvalidated }: WorkerChangeDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function confirm() {
    setBusy(true);
    setError(false);
    try {
      onSaved(await saveWorkerChange(api, change));
    } catch (err) {
      const invalid = workerChangeError(err);
      if (invalid) {
        onInvalidated(invalid);
      } else {
        setError(true);
        setBusy(false);
      }
    }
  }

  return { busy, error, confirm };
}

export function WorkerChangeDialog(props: WorkerChangeDialogProps) {
  const { change, onClose, onRestoreFocus, onInvalidated } = props;
  const { busy, error, confirm } = useWorkerConfirmation(props);
  const copy = changeCopy(change);

  function close(open: boolean) {
    if (open || busy) return;
    if (error) {
      onInvalidated({ kind: 'error', changed: true, message: 'Refresh to check whether the worker change was saved.' });
    } else {
      onClose();
    }
  }

  return (
    <AlertDialog open onOpenChange={close}>
      <AlertDialogContent
        className="wrap-anywhere"
        data-testid="project-workers-confirmation"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-fail">
            Couldn’t confirm the change. Retry to check or complete it.
          </p>
        )}
        <ConfirmationButtons
          busy={busy}
          destructive={change.kind !== 'grant'}
          label={error ? 'Retry' : copy.label}
          confirm={confirm}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmationButtons({
  busy,
  destructive,
  label,
  confirm,
}: {
  busy: boolean;
  destructive: boolean;
  label: string;
  confirm: () => Promise<void>;
}) {
  return (
    <AlertDialogFooter>
      <AlertDialogCancel disabled={busy} data-testid="project-workers-cancel">
        Cancel
      </AlertDialogCancel>
      <AlertDialogAction
        variant={destructive ? 'destructive' : 'default'}
        disabled={busy}
        data-testid="project-workers-confirm"
        onClick={(event) => {
          event.preventDefault();
          void confirm();
        }}
      >
        {busy ? 'Saving…' : label}
      </AlertDialogAction>
    </AlertDialogFooter>
  );
}

function changeCopy(change: WorkerChange) {
  const worker = change.worker.name;
  if (change.kind === 'retire') {
    return {
      title: `Retire ${worker}?`,
      description:
        'Everyone loses access to this worker, including its sessions, drafts, files, and shared links. Running work may finish. Published project material stays available.',
      label: 'Retire worker',
    };
  }
  const member = change.member.name;
  if (change.kind === 'revoke') {
    return {
      title: `Revoke access to ${worker} for ${member}?`,
      description: `${member} loses access to this worker immediately. Shared links they created on it close, and they lose access through links others shared with them. Running work may finish. Project membership and published material stay available.`,
      label: 'Revoke access',
    };
  }
  return {
    title: `Grant access to ${worker} for ${member}?`,
    description: `${member} gets a private workspace on this worker. Whoever runs the server has to start it there before ${member} can use it. Previously revoked shared links stay closed.`,
    label: 'Grant access',
  };
}
