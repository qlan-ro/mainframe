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
import { isWorkspace } from '@/lib/daemon/workspace';
import { hasTerminalsOf } from '@/store/worker-terminals';
import { signOutEverywhere } from './account';

export function SignOutEverywhere({ close }: { close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function confirm() {
    setBusy(true);
    setFailed(false);
    try {
      await signOutEverywhere();
      close();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && close()}>
      <AlertDialogContent data-testid="cloud-sign-out-everywhere-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out everywhere?</AlertDialogTitle>
          <AlertDialogDescription>
            Ends your Mainframe Cloud session on every computer and phone, including this one. Your projects, private
            sessions and personal workers stay.
            {hasTerminalsOf(isWorkspace) &&
              ' Terminals open in sessions on project workers are closed, and what runs in them stops.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed && (
          <p role="alert" className="text-sm text-fail">
            Couldn’t reach Mainframe Cloud. You’re still signed in everywhere. Try again.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            data-testid="cloud-sign-out-everywhere-confirm"
            onClick={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            {busy ? 'Signing out…' : 'Sign out everywhere'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
