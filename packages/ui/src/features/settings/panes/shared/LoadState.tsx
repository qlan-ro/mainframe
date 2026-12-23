import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function LoadError({ message, onRetry, testId }: { message: string; onRetry: () => void; testId: string }) {
  return (
    <div role="alert" className="grid gap-2 text-sm">
      <p className="text-fail">{message}</p>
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
