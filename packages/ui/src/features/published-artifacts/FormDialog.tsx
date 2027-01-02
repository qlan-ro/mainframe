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
import { useUnsavedForm } from '../shared/use-unsaved-form';
import type { useAction } from './requests';

interface Props {
  title: string;
  description: string;
  submit: string;
  testId: string;
  ready: boolean;
  /** Holds something a close would lose. */
  changed: boolean;
  /** Said when it closes with that, such as “The folder wasn’t created”. */
  notice: string;
  action: ReturnType<typeof useAction>;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}

/** A short form over the library. It closes once its action succeeds. */
export function FormDialog(props: Props) {
  const { title, description, submit, testId, ready, changed, notice, action, onSubmit, onClose, children } = props;
  const { leave, keepOpen, shown } = useUnsavedForm({ changed, saving: action.busy, notice, onClose });
  return (
    <Dialog open={shown} onOpenChange={(open) => !open && leave()}>
      <DialogContent showCloseButton={false} data-testid={testId} onInteractOutside={keepOpen}>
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
              onClick={() => leave()}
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
