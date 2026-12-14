'use client';

/**
 * The composer's right end (C8, C9): Send when idle; Stop while anything runs;
 * Stop plus one send arrow once there is something to send into a running
 * turn. Stop stays its own button, so it is always one click.
 *
 * `useCanSubmit` is subscribed HERE, not in `Composer`: it reads the live
 * draft text, so hoisting it would re-render the whole composer on every
 * keystroke.
 */
import { useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ArrowUpIcon, Loader2Icon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { ComposerHint } from '../composer-card-context';
import { useCanSubmit, type SubmitComposition } from '../segments/use-submit-composition';
import { alternateEnterLabel, otherDelivery } from './delivery-hint';
import { useCanSteer, useEnterMode } from './use-enter-mode';
import { useComposerStop, type ComposerStop } from './use-stop';
import { useStopShortcut } from './use-stop-shortcut';

const ROUND =
  'grid size-7 shrink-0 place-items-center rounded-full p-0 transition-[background-color,border-color,color,opacity] active:not-aria-[haspopup]:translate-y-0 disabled:opacity-100';
/** The action the composer offers: a foreground disc, so it inverts with the theme (#626). */
const FILLED = 'border-foreground bg-foreground text-card hover:bg-foreground hover:text-card hover:opacity-85';
/** Stop beside ↑: an outline, so the two never read as twin primaries. */
const QUIET = 'border-border bg-transparent text-foreground hover:bg-sidebar-accent hover:text-foreground';

function StopButton({ stop, quiet }: { stop: ComposerStop; quiet: boolean }) {
  const label = stop.stopping ? 'Stopping' : `Stop ${stop.target}`;
  return (
    <ComposerHint label={stop.stopping ? 'Stopping…' : `${label} ⌘.`}>
      <InputGroupButton
        size="sm"
        type="button"
        data-testid="chat-composer-cancel"
        data-stopping={stop.stopping || undefined}
        aria-label={label}
        disabled={stop.stopping}
        onClick={(event) => stop.stop(event.currentTarget)}
        className={cn(ROUND, stop.stopping ? 'border-input text-muted-foreground' : quiet ? QUIET : FILLED)}
      >
        {stop.stopping ? (
          <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" />
        ) : (
          <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
            <rect x="3.5" y="3.5" width="9" height="9" rx="2" />
          </svg>
        )}
      </InputGroupButton>
    </ComposerHint>
  );
}

function SendButton({ ready }: { ready: boolean }) {
  return (
    <ComposerHint label="Send ↵">
      <InputGroupButton
        size="sm"
        type="submit"
        data-testid="chat-composer-send"
        aria-label="Send"
        disabled={!ready}
        className={cn(ROUND, ready ? FILLED : 'border-input text-faint')}
      >
        <ArrowUpIcon className="size-4" />
      </InputGroupButton>
    </ComposerHint>
  );
}

const DELIVERY_LABEL = { queue: 'Queue message', steer: 'Steer: add to the running turn' } as const;

/**
 * Mid-run send (C9, #626): one plain arrow, the same for either default. Click
 * does what Enter does; only the empty field's placeholder names the choice.
 */
function DeliverButton({ submit }: { submit: SubmitComposition }) {
  const preferred = useEnterMode();
  const canSteer = useCanSteer();
  const alternate = canSteer
    ? `${alternateEnterLabel(isMacPlatform())} to ${otherDelivery(preferred)} instead`
    : undefined;
  return (
    <ComposerHint label="Send ↵">
      <InputGroupButton
        size="sm"
        type="button"
        data-testid="chat-composer-send-running"
        data-mode={preferred}
        aria-label={DELIVERY_LABEL[preferred]}
        aria-keyshortcuts="Enter"
        aria-description={alternate}
        onClick={() => submit(preferred)}
        className={cn(ROUND, FILLED)}
      >
        <ArrowUpIcon className="size-4" />
      </InputGroupButton>
    </ComposerHint>
  );
}

/** Stop and its shortcut, wherever the composer shows them; `quiet` while ↑ sits beside it. */
export function StopControl({ quiet = false }: { quiet?: boolean }) {
  const stop = useComposerStop();
  const anchor = useRef<HTMLSpanElement>(null);
  useStopShortcut(anchor, () => stop.stop(anchor.current), stop.running);
  return (
    <>
      <span ref={anchor} hidden />
      {stop.available && <StopButton stop={stop} quiet={quiet} />}
    </>
  );
}

export function SendControls({ submit }: { submit: SubmitComposition }) {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const canSubmit = useCanSubmit();
  const { available, stopping } = useComposerStop();

  // The mid-run arrow appears only while the turn runs: with sub-agents alone,
  // a new message starts a turn, so plain Send sits beside Stop.
  const deliver = isRunning && !stopping && canSubmit;
  const send = !isRunning && (canSubmit || !available);
  // The gap keeps a reach for ↑ from landing on Stop.
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <StopControl quiet={deliver || (send && canSubmit)} />
      {deliver && <DeliverButton submit={submit} />}
      {send && <SendButton ready={canSubmit} />}
    </div>
  );
}
