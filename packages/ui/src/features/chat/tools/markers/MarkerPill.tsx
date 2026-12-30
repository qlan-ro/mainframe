/**
 * A marker (T1g): a centred pill on the spine, outside the folded work. 26 px, fully rounded, hairline, icon then
 * label, on shadcn Trace: its words are a `TraceLine` and one with content is a `TraceCollapsible` whose trigger is the
 * pill and whose content is the card under it.
 */
import type { ReactElement, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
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
  target?: string;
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

/** The pill's words: glyph, label and target, and its receipt after a dot. */
function PillLine(props: MarkerPillProps) {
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
      <TraceTitle>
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

function StillPill(props: MarkerPillProps) {
  return (
    <div data-activity-id={props.activityId} className="flex w-full min-w-0 flex-col items-center gap-1.5">
      {withHint(
        props.hint,
        <button
          type="button"
          disabled
          data-testid={props.testId}
          data-state={props.state ?? 'done'}
          className={cn(PILL, props.state === 'failed' && 'text-fail', props.hint && 'pointer-events-none')}
        >
          <PillLine {...props} />
        </button>,
        false,
      )}
    </div>
  );
}

export function MarkerPill(props: MarkerPillProps) {
  const { open, setOpen } = useRowOpen(props.rowKey, props.defaultOpen);
  const { rowRef, beforeToggle } = useRowAnchor(open);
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
      className="items-center gap-1.5"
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
