import type { ComponentProps, HTMLAttributes, ReactNode } from 'react';
import { Item, ItemActions, ItemContent, ItemHeader, ItemMedia, ItemTitle } from '@/components/ui/item';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { visibleLine } from '../visible-text';

type GateAccent = 'primary' | 'warning';

/**
 * An unresolved gate reads as live via a tinted border + ring — Radix's own
 * focus vocabulary, so it follows light/dark for free. It replaced an inline
 * `boxShadow` built from `color-mix(…)` per accent, which could not.
 */
const ACCENT_RING: Record<GateAccent, string> = {
  primary: 'border-primary/40 ring-3 ring-primary/15',
  warning: 'border-warning-dot/45 ring-3 ring-warning-dot/15',
};

/**
 * Left inset that lines a gate's body rows up with GateHead's text column:
 * the px-4 gutter + the size-6 tile + the gap-2.5 between them. One constant so
 * the two consumers cannot drift from the head.
 */
export const GATE_BODY_INSET = 'gate-body-inset pl-[calc(1rem+1.5rem+0.625rem)]';

/** A gate's primary answer: white text needs the deeper blue (DESIGN.md, Deep Blue Fill). */
export const GATE_PRIMARY = 'bg-accent-fill text-white hover:brightness-108';

/** A gate's "1 of 3" counter badge; the answered question's pager draws the same one. */
export const GATE_COUNTER =
  'rounded-sm border border-input px-1.5 py-px font-mono text-caption/[normal] text-ink-secondary';

/** Every answer's button, and the outlined and refusing ones (DESIGN.md, Buttons). */
export const GATE_BUTTON = 'h-8 text-row font-medium shadow-none';
export const GATE_OUTLINE =
  'border-input bg-card text-foreground hover:bg-sidebar-accent dark:border-input dark:bg-card dark:hover:bg-sidebar-accent';
export const GATE_DANGER = 'bg-red/11 text-red hover:bg-red/19 dark:bg-red/11 dark:hover:bg-red/19';

/**
 * A gate is a question for the viewer, not a step the agent took: shadcn's Item, outside Trace, as the Tool recipe
 * draws a pending approval (todo #473). The Item stacks its header, body rows and answers, each full width.
 */
export function GateCardShell({
  resolved,
  accent = 'primary',
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { resolved?: boolean; accent?: GateAccent; children: ReactNode }) {
  return (
    // No width of its own: the gate matches the composer by inheriting the transcript column (#297).
    <Item
      variant="outline"
      data-testid="chat-gate-card"
      className={cn(
        // `clip`, not `hidden`: it is no scroll container, so a sticky footer answers to the gate's slot.
        'flex-col flex-nowrap items-stretch gap-0 overflow-clip rounded-tile bg-card p-0',
        resolved ? 'border-border' : ACCENT_RING[accent],
        className,
      )}
      {...props}
    >
      {children}
    </Item>
  );
}

/** The eyebrow and the title may be the asking agent's words: nothing in them hides, or moves the rest. */
interface GateHeadProps {
  icon: ReactNode;
  eyebrow: string;
  eyebrowClassName?: string;
  title: string;
  /** The title went through `visible-text` already. */
  titleSpelledOut?: boolean;
  /** Beside the title, such as how many lines change. */
  titleNote?: ReactNode;
  titleClassName?: string;
  /** One line that fades, for a name that can be long. */
  titleFades?: boolean;
  subtitle?: ReactNode;
  tileClassName?: string;
  right?: ReactNode;
}

export function GateHead({
  icon,
  eyebrow,
  eyebrowClassName = 'text-muted-foreground',
  title,
  titleSpelledOut,
  titleNote,
  titleClassName,
  titleFades,
  subtitle,
  tileClassName,
  right,
}: GateHeadProps) {
  const shownTitle = titleSpelledOut ? title : visibleLine(title);
  return (
    <ItemHeader className="justify-start gap-2.5 px-4 pt-3 pb-2">
      <ItemMedia
        variant="icon"
        data-testid="gate-head-tile"
        className={cn('size-6 rounded-sm border-0 bg-transparent', tileClassName)}
      >
        {icon}
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0">
        <span
          data-testid="gate-head-eyebrow"
          dir="ltr"
          className={cn('stored-order text-label/[1.45] font-medium', eyebrowClassName)}
        >
          {visibleLine(eyebrow)}
        </span>
        <ItemTitle
          data-testid="gate-head-title"
          dir="ltr"
          className={cn(
            'stored-order block w-auto wrap-anywhere text-title/[1.3] font-semibold text-foreground',
            titleClassName,
          )}
        >
          {titleFades ? <FadeLabel>{shownTitle}</FadeLabel> : shownTitle}
          {titleNote}
        </ItemTitle>
        {subtitle != null && <span className="text-meta/[1.45] text-muted-foreground">{subtitle}</span>}
      </ItemContent>
      {right != null && <ItemActions>{right}</ItemActions>}
    </ItemHeader>
  );
}

/**
 * Keeps a gate's answers in view while its card scrolls behind them, unless the window is too short to spare the
 * room. `-bottom-1` reaches past the slot's own padding, so nothing shows under them.
 */
export const GATE_PINNED = '[@container_(min-height:26rem)]:sticky [@container_(min-height:26rem)]:-bottom-1';

/** A gate's answers: the Item's actions, in its footer. */
export function GateActions({ className, ...props }: ComponentProps<'div'>) {
  return (
    <ItemActions
      data-gate-actions
      className={cn('basis-full flex-wrap justify-start gap-2 bg-card px-4 pt-1 pb-3', className)}
      {...props}
    />
  );
}
