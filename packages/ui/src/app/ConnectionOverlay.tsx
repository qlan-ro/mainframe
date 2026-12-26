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
      <Spinner />
      <div className="text-center">
        <p className="font-semibold text-foreground">{title}</p>
        <p className="mt-1 max-w-64 text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <Progress className="h-1 w-48" />
    </div>
  );
}

function Spinner(): React.ReactElement {
  return (
    <div className="relative size-11">
      <div className="absolute inset-0 rounded-full border-2 border-border" />
      <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-primary border-r-primary" />
      <div className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full bg-primary" />
    </div>
  );
}
