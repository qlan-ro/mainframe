import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Props {
  title: string;
  description: string;
  children: ReactNode;
  back?: () => void;
  aside?: ReactNode;
  next: { label: string; busy?: boolean; disabled: boolean; run: () => void };
}

/** One page of questions. Enter continues, as in any form. */
export function WizardPage({ title, description, children, back, aside, next }: Props) {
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
          {aside && <div className="sm:mr-auto">{aside}</div>}
          {back && (
            <Button type="button" variant="outline" onClick={back} data-testid="worker-setup-back">
              Back
            </Button>
          )}
          <Button type="submit" busy={next.busy} disabled={!next.busy && next.disabled} data-testid="worker-setup-next">
            {next.label}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
