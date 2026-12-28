import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ActionError } from './Fields';
import type { useAction } from './requests';

interface Props {
  title: string;
  description: string;
  submit: string;
  testId: string;
  ready: boolean;
  action: ReturnType<typeof useAction>;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}

/** A short form over the library. It closes once its action succeeds. */
export function FormDialog({ title, description, submit, testId, ready, action, onSubmit, onClose, children }: Props) {
  return (
    <Dialog open onOpenChange={(open) => !open && !action.busy && onClose()}>
      <DialogContent showCloseButton={false} data-testid={testId}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            // A portal's events bubble through React to the form that opened it.
            event.stopPropagation();
            if (!ready) return;
            void action.run(async () => {
              await onSubmit();
              onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          <ActionError error={action.error} />
          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              data-testid={`${testId}-cancel`}
              disabled={action.busy}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              type="submit"
              data-testid={`${testId}-submit`}
              busy={action.busy}
              disabledReason={ready ? undefined : 'Fill in the form first'}
            >
              {action.error ? 'Try again' : submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
