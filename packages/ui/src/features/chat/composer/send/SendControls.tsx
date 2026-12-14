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
  'grid size-7 shrink-0 place-items-center rounded-full p-0 transition-colors active:not-aria-[haspopup]:translate-y-0 disabled:opacity-100';
const READY =
  'border-primary bg-accent-fill text-primary-foreground hover:bg-accent-fill hover:text-primary-foreground hover:brightness-95';

function StopButton({ stop }: { stop: ComposerStop }) {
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
        className={cn(
          ROUND,
          stop.stopping
            ? 'border-input text-muted-foreground'
            : 'border-foreground bg-foreground text-card hover:bg-foreground hover:text-card hover:opacity-86',
        )}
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
        className={cn(ROUND, ready ? READY : 'border-input text-faint')}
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
        className={cn(ROUND, READY)}
      >
        <ArrowUpIcon className="size-4" />
      </InputGroupButton>
    </ComposerHint>
  );
}

/** Stop and its shortcut, wherever the composer shows them. */
export function StopControl() {
  const stop = useComposerStop();
  const anchor = useRef<HTMLSpanElement>(null);
  useStopShortcut(anchor, () => stop.stop(anchor.current), stop.running);
  return (
    <>
      <span ref={anchor} hidden />
      {stop.available && <StopButton stop={stop} />}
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
  // The gap keeps a reach for ↑ from landing on Stop.
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <StopControl />
      {deliver && <DeliverButton submit={submit} />}
      {!isRunning && (canSubmit || !available) && <SendButton ready={canSubmit} />}
    </div>
  );
}
