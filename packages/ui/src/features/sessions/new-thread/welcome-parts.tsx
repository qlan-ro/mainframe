import type { ReactNode } from 'react';

export const WELCOME_ROW =
  'group/row flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-left text-row/[22px] text-ink-secondary hover:bg-sidebar-accent hover:text-foreground focus-visible:focus-line-inset';
export const WELCOME_ICON = 'size-4 shrink-0 text-muted-foreground';
export const WELCOME_NOTE = 'min-w-0 truncate text-meta/[1.45] text-muted-foreground tabular-nums';

export function WelcomeHead({ project, children }: { project?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        data-testid="sessions-welcome-tile"
        className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] text-headline/[22px] font-semibold text-ink-secondary ring-1 ring-border ring-inset"
      >
        {project?.trim().charAt(0).toUpperCase() || '–'}
      </span>
      <div className="min-w-0">
        <h1 className="text-[19px]/6.5 font-semibold tracking-[-0.01em] wrap-anywhere text-foreground">
          {project ? `What’s next for ${project}?` : 'What’s next?'}
        </h1>
        <p data-testid="sessions-welcome-where" className="text-body/4.5 text-muted-foreground">
          {children}
        </p>
      </div>
    </div>
  );
}

export function WelcomeGroup({
  label,
  hideLabel,
  action,
  testId,
  children,
}: {
  label: string;
  hideLabel?: boolean;
  /** At the right end of the heading line. */
  action?: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} data-testid={testId} className="flex flex-col">
      {!hideLabel && (
        <div className="flex items-center justify-between gap-3 px-2 pb-1.5 text-label font-medium text-muted-foreground">
          <span aria-hidden>{label}</span>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}
