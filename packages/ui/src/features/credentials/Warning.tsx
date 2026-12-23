import type { ReactNode } from 'react';
import { TriangleAlertIcon } from 'lucide-react';

export function Warning({ testId, title, children }: { testId: string; title: ReactNode; children: ReactNode }) {
  return (
    <div
      className="flex gap-2.5 rounded-lg border border-warning-border bg-warning-surface px-3 py-2.5 text-sm"
      data-testid={testId}
    >
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="grid min-w-0 gap-0.5">
        <p className="font-medium text-warning">{title}</p>
        <div className="text-ink-secondary">{children}</div>
      </div>
    </div>
  );
}
