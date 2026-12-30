/** The frame and the row every section of the session panel shares: names and rows start on one edge, and space alone parts the sections. */
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import type { SessionPanelSectionKey } from '@/store/ui-prefs';
import { SECTION_LABEL } from './panel-sections';

export const SECTION_HEADER =
  'flex h-5 w-full shrink-0 items-center gap-1 px-4 text-left text-label font-semibold text-foreground';

const ROW =
  'mx-2 flex h-7 w-[calc(100%-1rem)] min-w-0 items-center gap-2 rounded-lg px-2 text-left text-body text-ink-secondary';

interface PanelSectionProps extends Omit<ComponentPropsWithRef<'section'>, 'title'> {
  section: SessionPanelSectionKey;
  /** One control on the label's trailing edge (Skills' Manage). */
  action?: ReactNode;
  /** Replaces the label line (Plan's is a disclosure). */
  header?: ReactNode;
}

export function PanelSection({ section, action, header, className, children, ...props }: PanelSectionProps) {
  return (
    <section aria-label={SECTION_LABEL[section]} className={cn('shrink-0 pt-3', className)} {...props}>
      {header ?? (
        <div className={SECTION_HEADER}>
          <h3 className="min-w-0">{SECTION_LABEL[section]}</h3>
          {action != null && <span className="ml-auto flex font-normal text-muted-foreground">{action}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

interface PanelRowProps extends Omit<ComponentPropsWithRef<'button'>, 'title' | 'value'> {
  label: ReactNode;
  labelClassName?: string;
  /** What the label's tooltip adds to the name; without it, it opens only for a name that is cut off. */
  tooltip?: ReactNode;
  /** Whether the row unfolds in place: an arrow after its name says so. */
  unfolds?: boolean;
  /** The value lane at the row's end. */
  value?: ReactNode;
}

export function PanelRow({ label, labelClassName, tooltip, unfolds, value, className, ...props }: PanelRowProps) {
  return (
    <button
      type="button"
      className={cn(
        ROW,
        'group/panel-row transition-colors hover:bg-sidebar-accent focus-visible:focus-line-inset disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <FadeLabel tooltip={tooltip} className={cn(!unfolds && 'flex-1', labelClassName)}>
        {label}
      </FadeLabel>
      {unfolds && (
        <ChevronRight
          aria-hidden
          className="-ml-1 size-3 shrink-0 text-muted-foreground group-aria-expanded/panel-row:rotate-90"
        />
      )}
      {value != null && <RowValue className="ml-auto">{value}</RowValue>}
    </button>
  );
}

export function RowValue({ className, ...props }: ComponentPropsWithRef<'span'>) {
  return (
    <span
      className={cn('flex shrink-0 items-center gap-1 text-meta/[1.45] text-muted-foreground tabular-nums', className)}
      {...props}
    />
  );
}

/** A line in place of rows, on their text edge. */
export function PanelNote({ className, ...props }: ComponentPropsWithRef<'div'>) {
  return <div className={cn('flex min-h-7 items-center px-4 text-body text-ink-secondary', className)} {...props} />;
}

/** "Show all N" / "Show fewer" under a capped list. */
export function ShowAllRow({
  count,
  all,
  onToggle,
  testId,
}: {
  count: number;
  all: boolean;
  onToggle: () => void;
  testId: string;
}) {
  return (
    <PanelRow
      data-testid={testId}
      aria-expanded={all}
      onClick={onToggle}
      unfolds
      label={all ? 'Show fewer' : `Show all ${count}`}
    />
  );
}
