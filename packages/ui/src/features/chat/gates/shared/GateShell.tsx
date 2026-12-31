import type { ComponentProps, HTMLAttributes, ReactNode } from 'react';
import { Item, ItemActions, ItemContent, ItemHeader, ItemMedia, ItemTitle } from '@/components/ui/item';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { visibleLine } from '../visible-text';

type GateAccent = 'primary' | 'warning' | 'question';

/**
 * An unresolved gate reads as live via a tinted border + ring — Radix's own
 * focus vocabulary, so it follows light/dark for free. It replaced an inline
 * `boxShadow` built from `color-mix(…)` per accent, which could not.
 */
const ACCENT_RING: Record<GateAccent, string> = {
  primary: 'border-primary/40 ring-3 ring-primary/15',
  warning: 'border-warning-dot/45 ring-3 ring-warning-dot/15',
  // A question sits right above the message box and takes its corners; its line is enough.
  question: 'rounded-[16px] border-primary/45',
};

/**
 * Left inset that lines a gate's body rows up with GateHead's text column:
 * the px-4 gutter + the size-6 tile + the gap-2.5 between them. One constant so
 * the two consumers cannot drift from the head.
 */
export const GATE_BODY_INSET = 'gate-body-inset pl-[calc(1rem+1.5rem+0.625rem)]';

/** The same for a question, whose bare 16 px icon stands in the column of its answers' marks. */
export const QUESTION_INSET = 'pl-[calc(1rem+1rem+0.625rem)]';

/** A gate's primary answer: white text needs the deeper blue (DESIGN.md, Deep Blue Fill). */
export const GATE_PRIMARY = 'bg-accent-fill text-white hover:brightness-108';

/** "1 of 3" in the corner of a question, live or answered. */
export const QUESTION_COUNTER = 'absolute top-3.5 right-4 text-meta/5 font-normal text-muted-foreground tabular-nums';

/** Every answer's button, and the outlined ones, Reject too (DESIGN.md, Buttons). */
export const GATE_BUTTON = 'h-8 text-row font-medium shadow-none';
export const GATE_OUTLINE =
  'border-input bg-card text-foreground hover:bg-sidebar-accent dark:border-input dark:bg-card dark:hover:bg-sidebar-accent';
/** An answer that is only a word: 16 px from the next one, with room around it to press. */
export const GATE_WORD = '-mx-[9px] h-8 px-2 text-row font-medium text-ink-secondary shadow-none hover:text-foreground';
export const GATE_WORDS = 'flex-wrap gap-x-4 gap-y-1';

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
  /** Anything but text went through `visible-text` already. */
  title: ReactNode;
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
  const shownTitle = titleSpelledOut || typeof title !== 'string' ? title : visibleLine(title);
  return (
    <ItemHeader data-gate-head className="justify-start gap-2.5 px-4 pt-3 pb-2">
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
      className={cn('basis-full flex-wrap justify-start gap-2 bg-card pt-1 pr-4 pb-3', GATE_BODY_INSET, className)}
      {...props}
    />
  );
}
