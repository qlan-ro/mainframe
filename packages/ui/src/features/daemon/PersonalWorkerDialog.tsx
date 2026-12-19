import { useRef, useState } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { mfToast } from '@/lib/toast';
import { installWorker } from './personal-worker';
import type { UseDaemonRegistryResult } from './use-daemon-registry';

interface Props {
  registry: UseDaemonRegistryResult;
  repair?: DaemonMeta;
  close: () => void;
  pairByUrl: () => void;
  /** A newly added worker continues to provider setup. */
  onPaired?: (id: string) => void;
}

function message(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    'message' in error &&
    typeof error.message === 'string' &&
    !(error instanceof Error)
  )
    return error.message;
  if (error instanceof Error && /^(This worker is already paired|Couldn’t finish pairing)/.test(error.message))
    return error.message;
  return 'Couldn’t connect. Check your SSH login and try again.';
}

function useSetup({ registry, repair, close, onPaired }: Props) {
  const [target, setTarget] = useState(repair?.host ?? '');
  const [label, setLabel] = useState(repair?.label ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  async function connect() {
    if (!target.trim() || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const paired = await installWorker(registry, target.trim(), label.trim(), repair);
      mfToast.success(paired.label + ' is paired');
      if (!repair && onPaired) onPaired(paired.id);
      else close();
    } catch (e) {
      setError(message(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { target, setTarget, label, setLabel, error, busy, connect };
}
type Setup = ReturnType<typeof useSetup>;

function WorkerLogin({ form, repair }: { form: Setup; repair?: DaemonMeta }) {
  const { target, setTarget, label, setLabel, busy } = form;
  return (
    <>
      {' '}
      <div className="grid gap-2">
        <Label htmlFor="ssh-worker-login">SSH login</Label>
        <Input
          id="ssh-worker-login"
          autoFocus
          autoComplete="off"
          disabled={busy || !!repair}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="alex@studio or an SSH alias"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="ssh-worker-label">Worker name (optional)</Label>
        <Input
          id="ssh-worker-label"
          disabled={busy}
          value={label}
          maxLength={64}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Studio"
        />
      </div>
    </>
  );
}
function Actions({ props, form }: { props: Props; form: Setup }) {
  const { repair, close, pairByUrl } = props;
  const { target, busy } = form;
  return (
    <DialogFooter>
      {!repair && (
        <Button type="button" className="mr-auto" variant="link" disabled={busy} onClick={pairByUrl}>
          Pair by URL instead
        </Button>
      )}
      <Button type="button" variant="outline" disabled={busy} onClick={close}>
        Cancel
      </Button>
      <Button type="submit" disabled={!target.trim() || busy}>
        {busy ? 'Connecting…' : repair ? 'Pair again' : 'Install and connect'}
      </Button>
    </DialogFooter>
  );
}

export function PersonalWorkerDialog(props: Props) {
  const { repair, close } = props;
  const form = useSetup(props);
  const { busy, connect, error } = form;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{repair ? 'Pair again' : 'Add personal worker'}</DialogTitle>
          <DialogDescription>
            Use a trusted SSH login for a Linux server. Mainframe installs the worker in your home folder and connects
            it to this Mac.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void connect();
          }}
          className="flex flex-col gap-4"
        >
          <WorkerLogin form={form} repair={repair} />
          {error && (
            <p role="alert" className="text-sm text-crit">
              {error}
            </p>
          )}
          <Actions form={form} props={props} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
