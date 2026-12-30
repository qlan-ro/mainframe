/**
 * A marker (T1g): a pill outside the folded work, centred on the spine, or at the answers' left edge in a bot's chat.
 * 26 px, fully rounded, hairline, icon then label, on shadcn Trace: its words are a `TraceLine` and one with content is
 * a `TraceCollapsible` whose trigger is the pill and whose content is the card under it.
 */
import { useRef, type ReactElement, type ReactNode, type Ref } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useIsTruncated } from '@/lib/ui/use-is-truncated';
import { Hint } from '@/components/ui/hint';
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';
import { useCutLabel } from '@/components/ui/trace-cut-label';
import { useAnswersOnly } from '../../messages/bot/bot-look';
import { RowGlyph, Spinner } from '../../messages/turn/RowGlyph';
import { useRowAnchor } from '../../messages/turn/use-row-anchor';
import { useRowOpen } from '../../messages/turn/use-row-open';

export interface MarkerPillProps {
  /** Disclosure identity, kept across virtualization. */
  rowKey: string;
  testId: string;
  icon: LucideIcon;
  /** A failed pill keeps its own icon. */
  keepIcon?: boolean;
  defaultOpen?: boolean;
  label: string;
  target?: ReactNode;
  mono?: boolean;
  receipt?: string;
  state?: 'done' | 'running' | 'failed';
  hint?: string;
  /** Why it failed, in grey after the label. */
  reason?: string;
  activityId?: string;
  /** The calls its closed card holds, for a jump to open it. */
  activityGroup?: string;
  children?: ReactNode;
}

const PILL =
  'inline-flex h-6.5 max-w-full min-w-0 items-center gap-1.5 rounded-[13px] bg-card px-[11px] shadow-[inset_0_0_0_1px_var(--border)] focus-visible:focus-line';

/** Where a pill and its card stand. In a bot's chat they take an answer's place: its left edge, at most its width. */
function usePlace() {
  return useAnswersOnly()
    ? '-ml-(--mf-tr-outset) max-w-[calc((100%+var(--mf-tr-outset))*0.8)] items-start'
    : 'items-center';
}

/** The pill's words: glyph, label and target, and its receipt after a dot. */
function PillLine({ titleRef, ...props }: MarkerPillProps & { titleRef?: Ref<HTMLSpanElement> }) {
  const { target, receipt, state = 'done' } = props;
  return (
    <TraceLine
      status={state === 'running' ? 'running' : state === 'failed' ? 'error' : undefined}
      statusLabel=""
      className="mf-tr-marker-label gap-1.5 text-(--mf-tr-muted) in-[button:hover]:text-foreground"
    >
      <TraceIcon className="[&_svg]:size-3.5">
        <RowGlyph icon={props.icon} status={state === 'failed' && !props.keepIcon ? 'failed' : 'success'} />
      </TraceIcon>
      <TraceTitle ref={titleRef} className="mr-0 mask-none pr-0 text-ellipsis">
        {props.label}
        {target && (
          <>
            {' '}
            <span
              className={cn(
                state !== 'failed' && 'text-(--mf-tr-secondary)',
                props.mono ? 'mf-tr-mono font-normal' : 'font-medium',
              )}
            >
              {target}
            </span>
          </>
        )}
      </TraceTitle>
      {props.reason && <TraceDescription className="-ml-1 truncate">{props.reason}</TraceDescription>}
      {(receipt || state === 'running') && (
        <TraceDescription className="inline-flex items-center gap-1 text-inherit">
          <span aria-hidden className="mr-0.5">
            ·
          </span>
          {state === 'running' && <Spinner className="size-3" />}
          {receipt && <span>{receipt}</span>}
        </TraceDescription>
      )}
    </TraceLine>
  );
}

function withHint(hint: string | undefined, pill: ReactElement, focusable: boolean): ReactNode {
  if (!hint) return pill;
  return (
    <Hint label={<span className="block max-w-xs break-all">{hint}</span>}>
      {focusable ? (
        pill
      ) : (
        <span tabIndex={0} className="inline-flex max-w-full rounded-[13px] focus-visible:focus-line">
          {pill}
        </span>
      )}
    </Hint>
  );
}

/** Its words in full, on hover and focus, while they are cut off. */
function CutPill({ cut, children }: { cut: boolean; children: ReactElement }) {
  const { handlers, label } = useCutLabel();
  return (
    <span
      {...handlers}
      tabIndex={cut ? 0 : undefined}
      className="relative inline-flex max-w-full rounded-[13px] focus-visible:focus-line"
    >
      {children}
      {label}
    </span>
  );
}

function StillPill(props: MarkerPillProps) {
  const title = useRef<HTMLSpanElement>(null);
  const cut = useIsTruncated(title, `${props.label} ${props.target}`);
  const pill = (
    <button
      type="button"
      disabled
      data-testid={props.testId}
      data-state={props.state ?? 'done'}
      className={cn(PILL, 'pointer-events-none', props.state === 'failed' && 'text-fail')}
    >
      <PillLine {...props} titleRef={title} />
    </button>
  );
  return (
    <div data-activity-id={props.activityId} className={cn('flex w-full min-w-0 flex-col gap-1.5', usePlace())}>
      {props.hint ? withHint(props.hint, pill, false) : <CutPill cut={cut}>{pill}</CutPill>}
    </div>
  );
}

export function MarkerPill(props: MarkerPillProps) {
  const { open, setOpen } = useRowOpen(props.rowKey, props.defaultOpen);
  const { rowRef, beforeToggle } = useRowAnchor(open);
  const place = usePlace();
  if (!props.children) return <StillPill {...props} />;
  return (
    <TraceCollapsible
      ref={rowRef}
      data-activity-id={props.activityId}
      data-activity-group={props.activityGroup}
      retain={false}
      open={open}
      onOpenChange={(next) => {
        beforeToggle();
        setOpen(next);
      }}
      className={cn('gap-1.5', place)}
    >
      {withHint(
        props.hint,
        <TraceCollapsibleTrigger
          data-testid={props.testId}
          data-state={props.state ?? 'done'}
          className={cn(PILL, 'hover:bg-muted', props.state === 'failed' && 'text-fail')}
        >
          <PillLine {...props} />
        </TraceCollapsibleTrigger>,
        true,
      )}
      <TraceCollapsibleContent inset={false} className="flex w-full justify-center">
        <MarkerCard testId={`${props.testId}-body`}>{props.children}</MarkerCard>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** The card under a pill, and an answered question's own. */
export function MarkerCard({ id, testId, children }: { id?: string; testId: string; children: ReactNode }) {
  return (
    <div
      id={id}
      data-testid={testId}
      className="mb-1 w-full max-w-[600px] min-w-0 rounded-[12px] bg-card px-3.5 py-2.5 mf-tr-marker-body shadow-[inset_0_0_0_1px_var(--border)]"
    >
      {children}
    </div>
  );
}
