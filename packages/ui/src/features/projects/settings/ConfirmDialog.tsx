import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Failure } from './Failure';
import { useFocusBack } from './use-focus-back';

interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  action: string;
  testId: string;
  /** The dialog stays open with the reason when this rejects. */
  confirm: () => Promise<void>;
  close: () => void;
}

export function ConfirmDialog({ title, children, action, testId, confirm, close }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const focusBack = useFocusBack();
  async function run() {
    setBusy(true);
    setError('');
    try {
      await confirm();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That didn’t work. Try again.');
      setBusy(false);
    }
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && close()}>
      <AlertDialogContent data-testid={testId} onCloseAutoFocus={focusBack}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <Failure>{error}</Failure>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} data-testid={`${testId}-cancel`}>
            Cancel
          </AlertDialogCancel>
          <Button variant="destructive" disabled={busy} data-testid={`${testId}-confirm`} onClick={() => void run()}>
            {action}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
