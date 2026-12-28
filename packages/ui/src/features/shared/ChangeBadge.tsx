import type { GitStatusKind } from '@/lib/git-status-kind';
import { KIND_LABEL } from '@/lib/git-status-kind';
import { cn } from '@/lib/utils';

/** The letter reads at 10.2:1 or better on every tint in both themes. */
const TINT: Record<GitStatusKind, string> = {
  added: 'bg-success/[12.16%]',
  modified: 'bg-warning-surface',
  deleted: 'bg-destructive/[12.16%]',
  renamed: 'bg-warning-surface',
};

interface Props extends React.ComponentProps<'span'> {
  status: GitStatusKind;
}

/** What happened to a changed file, as its letter on a tint. */
export function ChangeBadge({ status, className, ...props }: Props) {
  return (
    <span
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded font-mono text-xs font-extrabold text-foreground',
        TINT[status],
        className,
      )}
      {...props}
    >
      {KIND_LABEL[status]}
    </span>
  );
}
