import { useRef } from 'react';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { saveWorkerChange, workerChangeError, type WorkerChange, type WorkerView } from './worker-state';

interface WorkerChangeDialogProps {
  api: CloudWorkersApi;
  change: WorkerChange;
  anchor?: HTMLElement;
  onClose: () => void;
  onSaved: (worker: CloudWorker) => void;
  onInvalidated: (view: WorkerView) => void;
}

export function WorkerChangeDialog(props: WorkerChangeDialogProps) {
  const { api, change, anchor, onClose, onSaved, onInvalidated } = props;
  const uncertain = useRef(false);
  const copy = changeCopy(change);

  async function save() {
    try {
      onSaved(await saveWorkerChange(api, change));
    } catch (err) {
      const invalid = workerChangeError(err);
      if (invalid) return onInvalidated(invalid);
      uncertain.current = true;
      throw new Error('Couldn’t confirm the change. Try again to check or complete it.');
    }
  }

  function cancel() {
    if (uncertain.current) {
      onInvalidated({ kind: 'error', message: 'it isn’t clear whether the change was saved' });
    } else {
      onClose();
    }
  }

  return (
    <ConfirmDialog
      open
      anchor={anchor}
      title={copy.title}
      name={copy.name}
      body={copy.description}
      action={save}
      destructive={change.kind !== 'grant'}
      confirmLabel={copy.label}
      pendingLabel="Saving…"
      testid="project-workers"
      onConfirm={() => undefined}
      onCancel={cancel}
    />
  );
}

function changeCopy(change: WorkerChange) {
  const worker = change.worker.name;
  if (change.kind === 'retire') {
    return {
      title: 'Remove worker from this project?',
      name: worker,
      description:
        'Everyone loses access to this worker, including its sessions, drafts, files and shared links. Running work may finish. Published project material stays available.',
      label: 'Remove worker',
    };
  }
  const member = change.member.name;
  if (change.kind === 'revoke') {
    return {
      title: 'Remove access to this worker?',
      name: member,
      description: `${member} loses access to ${worker} immediately. Shared links they created on it close, and they lose access through links others shared with them. Running work may finish. Project membership and published material stay available.`,
      label: 'Remove access',
    };
  }
  return {
    title: 'Allow use of this worker?',
    name: member,
    description: `${member} gets a private workspace on ${worker}. Whoever runs the server has to start it there before ${member} can use it. Shared links closed earlier stay closed.`,
    label: 'Allow',
  };
}
