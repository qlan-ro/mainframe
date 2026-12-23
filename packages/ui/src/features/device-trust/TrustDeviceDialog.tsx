import { useState } from 'react';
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
import { DeviceCode } from './DeviceCode';

interface TrustDeviceDialogProps {
  /** Whose device it is, once the project's members are known. */
  name?: string;
  code: string;
  /** This device is trusted already; only the other person still has to compare the code. */
  trusted?: boolean;
  onTrust: () => Promise<void>;
  onClose: () => void;
}

/** The one question both people answer: the sharer about a new reader, and the reader about the sharer. */
export function TrustDeviceDialog({ name = 'your teammate', code, trusted, onTrust, onClose }: TrustDeviceDialogProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function trust() {
    setBusy(true);
    setFailed(false);
    try {
      await onTrust();
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent data-testid="device-trust-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{trusted ? `Compare this code with ${name}` : `Trust ${name}’s device?`}</AlertDialogTitle>
          <AlertDialogDescription>
            Call {name} or use another chat app, and check that you both see this code.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <DeviceCode code={code} />
        {failed && (
          <p role="alert" className="text-sm text-fail" data-testid="device-trust-error">
            Couldn’t save this. Try again.
          </p>
        )}
        <AlertDialogFooter>
          {!trusted && (
            <AlertDialogCancel disabled={busy} data-testid="device-trust-cancel">
              Cancel
            </AlertDialogCancel>
          )}
          <AlertDialogAction
            disabled={busy}
            data-testid="device-trust-confirm"
            onClick={(event) => {
              event.preventDefault();
              void trust();
            }}
          >
            {trusted ? 'Done' : 'Trust this device'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
