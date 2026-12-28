import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Props {
  title: string;
  action: string;
  /** Why nothing can be confirmed yet. */
  missing?: string;
  confirm: () => void;
  cancel: () => void;
  dismiss: () => void;
  /** At the left of the buttons. */
  footer: ReactNode;
  children: ReactNode;
}

export function PickerFrame({ title, action, missing, confirm, cancel, dismiss, footer, children }: Props) {
  return (
    <Dialog open onOpenChange={(open) => !open && dismiss()}>
      <DialogContent
        data-testid="directory-picker"
        className="flex max-h-[70vh] flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3">
          <DialogTitle fade>{title}</DialogTitle>
        </DialogHeader>
        {children}
        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-3 border-t px-4 py-3 sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-3">{footer}</div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" data-testid="directory-picker-cancel" onClick={cancel}>
              Cancel
            </Button>
            <Button data-testid="directory-picker-confirm" disabledReason={missing} onClick={confirm}>
              {action}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
