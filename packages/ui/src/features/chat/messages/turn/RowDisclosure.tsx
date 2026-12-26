/**
 * The one row of the transcript (T1), on shadcn Trace: glyph, verb, target, where and receipt on one `TraceLine`, with
 * Trace's chevron after the words and the body under it: a list of steps beside Trace's guide line, code or output
 * without one. A row with a body is a `TraceCollapsible` whose trigger is the line; actions sit beside the trigger,
 * never in it. The trigger is the first `aria-expanded` control inside, which is how an Activity jump opens the row.
 */
import { Hint } from '@/components/ui/hint';
import { FadeLabel } from '@/components/ui/fade-label';
import type { ReactElement, ReactNode, Ref } from 'react';
import { Slot } from 'radix-ui';
import { isTouchTranscript } from '../../transcript-density';
import { cn } from '@/lib/utils';
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
  type TraceStatus,
} from '@/components/ui/trace';
import { FileTarget } from './FileTarget';
import { useRowAnchor } from './use-row-anchor';
import { useRowOpen } from './use-row-open';

export interface RowDisclosureProps {
  /** Disclosure identity: kept across virtualization and reloads of the window. */
  rowKey: string;
  /** Identities the row may have had before: a choice made under one of them still holds (`useRowOpen`). */
  earlierKeys?: readonly string[];
  testId: string;
  /** Accessible name, "Ran cargo test": the trigger's tooltip. */
  name: string;
  /** Read before the words by assistive tech: "Failed". */
  statusWord?: string;
  /** Trace's status: the line's tone, and the sweep while it runs. */
  status?: TraceStatus;
  statusLine?: ReactNode;
  thinkingCandidate?: boolean;
  announcement?: string;
  icon: ReactNode;
  verb: ReactNode;
  strong?: boolean;
  /** One of a plain list: no icon of its own, and how it ended stands at the right edge. */
  listed?: boolean;
  target?: string;
  mono?: boolean;
  /** The target is a name that stands out in its row. */
  strongTarget?: boolean;
  where?: string;
  receipt?: ReactNode;
  actions?: ReactNode;
  /** A press of the row's own, in place of unfolding: a trigger the row covers itself with. */
  press?: ReactElement;
  /** An icon after the words, for a row whose press opens something else. */
  trailing?: ReactNode;
  children?: ReactNode;
  /** The body is code or a call's output (Code Block, diff, terminal), which has its own border: no guide line beside it. */
  output?: boolean;
  defaultOpen?: boolean;
  filePath?: string;
  /** The tool the row stands for. */
  tool?: string;
  anchor?: { 'data-activity-id'?: string; 'data-activity-group'?: string };
}

export function traceStatus(status: string): TraceStatus | undefined {
  switch (status) {
    case 'running':
      return 'running';
    case 'failed':
      return 'error';
    case 'needs-you':
      return 'warn';
    case 'stopped':
    case 'interrupted':
      return 'stopped';
    case 'queued':
      return 'pending';
    default:
      return undefined;
  }
}

function spokenStatus({ statusWord, verb }: RowDisclosureProps): string | undefined {
  return statusWord && typeof verb === 'string' && verb.startsWith(statusWord) ? '' : statusWord;
}

function RowLine(props: RowDisclosureProps) {
  const { target, where, receipt, status } = props;
  return (
    // A live row's verb may say its status already ("Running pnpm test"): it is spoken once.
    <TraceLine status={status} statusLabel={spokenStatus(props)} className={cn(props.listed && 'w-full flex-1')}>
      <TraceIcon className="empty:hidden">{!props.listed && props.icon}</TraceIcon>
      <TraceTitle
        className={cn(
          props.strong && 'font-medium',
          props.listed && status !== 'error' && 'text-foreground',
          props.filePath && 'flex items-baseline gap-1',
        )}
      >
        {props.verb}
        {target && (
          <>
            {' '}
            {props.filePath ? (
              <FileTarget path={target} />
            ) : (
              <span
                className={cn(
                  props.mono && 'mf-tr-mono',
                  props.strongTarget && 'text-(--mf-tr-secondary)',
                  props.strongTarget && !props.mono && 'font-medium',
                )}
              >
                {target}
              </span>
            )}
          </>
        )}
      </TraceTitle>
      {where && (
        <FadeLabel className={cn('max-w-[40%] shrink-0', props.listed && 'text-muted-foreground')}>{where}</FadeLabel>
      )}
      {receipt && (
        <TraceDescription
          data-testid={`${props.testId}-receipt`}
          className={cn(props.listed && 'ml-auto', props.listed && status === 'error' && 'text-fail')}
        >
          {receipt}
        </TraceDescription>
      )}
      {props.trailing && <TraceIcon>{props.trailing}</TraceIcon>}
    </TraceLine>
  );
}

/** Trace's nested list (`TraceCollapsibleContent`): its guide line and indent, for steps drawn per entry across messages. */
export const TRACE_GUIDE = 'mf-tr-work-guide ml-[calc(--spacing(2)-1px)] border-l pl-4';

function Line({ props, trigger }: { props: RowDisclosureProps; trigger?: ReactNode }) {
  return (
    // A right-click on the row, not on its body, offers the file's paths.
    <div
      data-file-path={props.filePath}
      data-transcript-row-line
      className={cn(
        'group/step-line relative flex w-full min-w-0 items-center gap-1',
        props.thinkingCandidate ? 'min-h-6.5' : 'min-h-6',
      )}
    >
      {trigger ?? <RowLine {...props} />}
      {props.announcement !== undefined && (
        <span role="status" className="sr-only">
          {props.announcement}
        </span>
      )}
      {props.press && (
        <Slot.Root className="absolute inset-0 rounded-md outline-none focus-visible:focus-line-inset">
          {props.press}
        </Slot.Root>
      )}
      {props.actions && (
        <span className={cn('relative -my-1 flex shrink-0 items-center', props.listed && 'min-w-12')}>
          {props.actions}
        </span>
      )}
    </div>
  );
}

function DisclosureLine({ props }: { props: RowDisclosureProps }) {
  return (
    <Line
      props={props}
      trigger={
        <TraceCollapsibleTrigger
          data-testid={`${props.testId}-toggle`}
          title={props.name}
          quietChevron={!!props.statusLine}
          className={cn(
            props.listed && 'flex-1',
            props.tool &&
              !isTouchTranscript() &&
              '[&>[data-slot=trace-icon]]:opacity-0 group-hover/step-line:[&>[data-slot=trace-icon]]:opacity-100 group-focus-within/step-line:[&>[data-slot=trace-icon]]:opacity-100',
          )}
        >
          {props.statusLine ?? <RowLine {...props} />}
        </TraceCollapsibleTrigger>
      }
    />
  );
}

export function RowDisclosure(props: RowDisclosureProps) {
  const { open, setOpen } = useRowOpen(props.rowKey, props.defaultOpen, props.earlierKeys);
  const { rowRef, beforeToggle } = useRowAnchor(open);
  const root = {
    ref: rowRef,
    'data-testid': props.testId,
    'data-tool': props.tool,
    // Only a body without rows of its own: pointing at one of those must not show these actions.
    className: cn('group/row min-w-0', props.output && 'group/output-row'),
    ...props.anchor,
  };
  if (!props.children)
    return (
      <div {...root} data-state="closed">
        <Line props={props} trigger={props.statusLine} />
      </div>
    );
  return (
    <TraceCollapsible
      {...root}
      // The disclosure store keeps the viewer's choice; nothing else may restore one over it.
      retain={false}
      open={open}
      onOpenChange={(next) => {
        beforeToggle();
        setOpen(next);
      }}
    >
      <DisclosureLine props={props} />
      {/* Rows inside keep the steps' rhythm: a 24 px line every 28 px, as Trace's list spaces them. */}
      <TraceCollapsibleContent
        data-testid={`${props.testId}-body`}
        animate={false}
        guide={!props.output}
        className="flex flex-col gap-1"
      >
        {props.children}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** A 24 px action beside a row's trigger or in a footer. */
export function RowAction({
  label,
  testId,
  onClick,
  hoverOnly = false,
  busy = false,
  desktopOnly = false,
  ref,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  /** Shown while the row is hovered or holds focus. */
  hoverOnly?: boolean;
  /** Under way: it keeps its place and focus, and takes no second click. */
  busy?: boolean;
  desktopOnly?: boolean;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <Hint label={label}>
      <button
        ref={ref}
        type="button"
        data-testid={testId}
        data-transcript-row-action
        data-transcript-desktop-action={desktopOnly || undefined}
        aria-label={label}
        aria-disabled={busy || undefined}
        onClick={busy ? undefined : onClick}
        className={cn(
          'size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:focus-line-inset [&_svg]:size-3.5',
          hoverOnly
            ? 'hidden group-focus-within/step-line:grid group-hover/step-line:grid group-focus-within/output-row:grid group-hover/output-row:grid [@media(hover:none)]:grid'
            : 'grid',
        )}
      >
        {children}
      </button>
    </Hint>
  );
}
