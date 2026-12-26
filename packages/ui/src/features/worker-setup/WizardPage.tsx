import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Props {
  title: string;
  description: string;
  children: ReactNode;
  aside?: string | false;
  next: { label: string; busy?: boolean; disabled: boolean; reason?: string; run: () => void };
}

/** One page of questions. Enter continues, as in any form. */
export function WizardPage({ title, description, children, aside, next }: Props) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <form
        className="grid min-w-0 gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!next.disabled) next.run();
        }}
      >
        {children}
        <DialogFooter>
          {aside && <p className="self-center text-meta text-muted-foreground sm:mr-auto">{aside}</p>}
          <Button
            type="submit"
            busy={next.busy}
            disabledReason={next.disabled ? (next.reason ?? 'Fill in this page first') : undefined}
            data-testid="worker-setup-next"
          >
            {next.label}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
