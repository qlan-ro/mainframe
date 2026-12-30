import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface Props {
  icon: LucideIcon;
  testId: string;
  children: ReactNode;
  actions?: ReactNode;
}

/** One line about the open artifact, with what to do about it. */
export function ArtifactBanner({ icon: Icon, testId, children, actions }: Props) {
  return (
    <div
      role="status"
      data-testid={testId}
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-muted px-4 py-2 text-sm"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1 wrap-anywhere">{children}</p>
      {actions}
    </div>
  );
}
