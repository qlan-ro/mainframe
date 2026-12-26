import { Spinner } from '@/components/ui/spinner';
import React from 'react';
import ReactDOM from 'react-dom';
import { Progress } from '@/components/ui/progress';

interface ConnectionOverlayProps {
  open: boolean;
  title: string;
  subtitle: string;
  testId: string;
}

export function ConnectionOverlay({ open, ...props }: ConnectionOverlayProps): React.ReactElement | null {
  if (!open) return null;
  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[11000] flex items-center justify-center bg-background/60 backdrop-blur-[10px] backdrop-saturate-125">
      <Card {...props} />
    </div>,
    document.body,
  );
}

function Card({ title, subtitle, testId }: { title: string; subtitle: string; testId: string }): React.ReactElement {
  return (
    <div
      data-testid={testId}
      className="flex min-w-80 flex-col items-center gap-4 rounded-xl border bg-popover px-9 pt-7 pb-6 shadow-lg"
    >
      <Spinner className="size-6 text-muted-foreground" />
      <div className="text-center">
        <p className="font-semibold text-foreground">{title}</p>
        <p className="mt-1 max-w-64 text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <Progress className="h-1 w-48" />
    </div>
  );
}
