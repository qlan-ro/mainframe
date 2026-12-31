import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';

/** Whose page a sidebar row opens, after the row's name. Shrinks away before the name does. */
export function RoleLabel({ children, className }: { children: string; className?: string }) {
  return (
    <FadeLabel
      tooltip={null}
      data-testid="role-label"
      className={cn('shrink-9999 indent-1.5 text-meta font-normal text-muted-foreground', className)}
    >
      <span className="sr-only">, </span>
      {children}
    </FadeLabel>
  );
}
