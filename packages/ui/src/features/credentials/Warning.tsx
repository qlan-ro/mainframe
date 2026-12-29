import type { ReactNode } from 'react';
import { TriangleAlertIcon } from 'lucide-react';

export function Warning({ testId, title, children }: { testId: string; title: ReactNode; children: ReactNode }) {
  return (
    <div className="flex gap-2.5 text-sm" data-testid={testId}>
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className="grid min-w-0 gap-0.5">
        <p className="font-medium text-foreground">{title}</p>
        <div className="text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}
