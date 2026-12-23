import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface LoadErrorProps {
  message: string;
  /** The reason, on a line of its own. */
  detail?: string;
  onRetry: () => void;
  testId: string;
}

export function LoadError({ message, detail, onRetry, testId }: LoadErrorProps) {
  return (
    <div role="alert" className="grid gap-2 text-sm">
      <div>
        <p className="text-fail">{message}</p>
        {detail && <p className="text-xs wrap-anywhere text-muted-foreground">{detail}</p>}
      </div>
      <Button variant="outline" size="sm" className="justify-self-start" data-testid={testId} onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function LoadingLine({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      <RotateCw size={14} className="animate-spin" />
      {label}
    </div>
  );
}
