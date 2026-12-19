import { useState } from 'react';
import type { CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createRequestId } from '../cloud-team/cloud-errors';
import { workerFailure, type WorkerFailure } from './worker-state';

const FAILURE: Record<WorkerFailure, string> = {
  denied: 'You no longer have permission to add workers to this project.',
  changed: 'This worker ID is already registered or the project changed. Check the ID and try again.',
  rejected: 'Cloud didn’t accept this registration. Check the name and ID.',
  uncertain: 'Couldn’t confirm registration. Try again to finish it.',
};

interface RegistrationProps {
  api: CloudWorkersApi;
  projectName?: string;
  onClose: () => void;
  onRegistered: () => void;
}

function useRegistration({ api, onRegistered }: RegistrationProps) {
  const [name, rename] = useState('');
  const [projectWide, setProjectWide] = useState(true);
  const [id, identify] = useState('');
  const [retry, setRetry] = useState<Parameters<CloudWorkersApi['register']>[0]>();
  const [failure, setFailure] = useState<WorkerFailure>();
  const [busy, setBusy] = useState(false);
  const input = { name: name.trim(), publicId: id.trim(), projectWide };
  const valid = !!input.name && !/[/\\]/.test(input.name) && /^[a-zA-Z0-9_-]{1,128}$/.test(input.publicId);
  async function submit() {
    if (!valid || busy) return;
    const attempt =
      retry && retry.name === input.name && retry.publicId === input.publicId && retry.projectWide === projectWide
        ? retry
        : { ...input, requestId: createRequestId() };
    setBusy(true);
    try {
      await api.register(attempt);
      onRegistered();
    } catch (error) {
      const kind = workerFailure(error);
      setFailure(kind);
      setRetry(kind === 'uncertain' ? attempt : undefined);
      setBusy(false);
    }
  }
  return { projectWide, setProjectWide, name, rename, id, identify, failure, busy, valid, submit };
}

function WorkerFields({ form }: { form: ReturnType<typeof useRegistration> }) {
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="worker-name">Worker name</Label>
        <Input
          id="worker-name"
          autoFocus
          value={form.name}
          onChange={(event) => form.rename(event.target.value)}
          disabled={form.busy}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="worker-public">Public worker ID</Label>
        <Input
          id="worker-public"
          value={form.id}
          onChange={(event) => form.identify(event.target.value)}
          disabled={form.busy}
          autoComplete="off"
        />
        <p className="text-sm text-muted-foreground">Use the ID from setup. Never enter a password or access token.</p>
      </div>
      <div className="grid gap-1">
        <Label className="flex items-center gap-2" htmlFor="worker-project-wide">
          <Checkbox
            id="worker-project-wide"
            checked={form.projectWide}
            disabled={form.busy}
            onCheckedChange={(checked) => form.setProjectWide(checked === true)}
            aria-describedby="worker-audience"
          />
          Give current and future project members access
        </Label>
        <p id="worker-audience" className="text-sm text-muted-foreground">
          {form.projectWide
            ? 'Each member gets a private workspace. Runs use the worker’s provider accounts.'
            : 'Only you can run work here until you grant access in project settings.'}
        </p>
      </div>
    </>
  );
}

export function RegisterWorker(props: RegistrationProps) {
  const { onClose, projectName } = props;
  const form = useRegistration(props);
  const { busy, valid, failure, submit } = form;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{projectName ? `Add worker to ${projectName}` : 'Add project worker'}</DialogTitle>
          <DialogDescription>
            Register a server already set up for Mainframe by its public worker ID. This doesn’t install anything.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <WorkerFields form={form} />
          {failure && (
            <p role="alert" className="text-sm text-fail">
              {FAILURE[failure]}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy ? 'Registering…' : 'Register worker'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
