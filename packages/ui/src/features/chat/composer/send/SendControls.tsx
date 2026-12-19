'use client';

/**
 * The composer's right end (C8, C9): one button. Stop while something runs
 * and the draft is empty; otherwise the send action, ↑ into a running turn.
 * ⌘. stops either way.
 *
 * The draft hooks are subscribed HERE, not in `Composer`: they read the live
 * draft text, so hoisting them would re-render the whole composer on every
 * keystroke.
 */
import { useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ArrowUpIcon, Loader2Icon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { useHasBotMention, type LexicalComposerBridge } from '../lexical/lexical-bridge';
import { ComposerHint } from '../composer-card-context';
import { useCanSubmit, useHasDraft, type SubmitComposition } from '../segments/use-submit-composition';
import { alternateEnterLabel, otherDelivery } from './delivery-hint';
import { useCanSteer, useEnterMode } from './use-enter-mode';
import { useComposerStop, type ComposerStop } from './use-stop';
import { useStopShortcut } from './use-stop-shortcut';

const ROUND =
  'grid size-7 shrink-0 place-items-center rounded-full p-0 transition-[background-color,border-color,color,opacity] active:not-aria-[haspopup]:translate-y-0 disabled:opacity-100';
/** The action the composer offers: a foreground disc, so it inverts with the theme (#626). */
const FILLED = 'border-foreground bg-foreground text-card hover:bg-foreground hover:text-card hover:opacity-85';
const IDLE = 'border-input text-faint';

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
        className={cn(ROUND, stop.stopping ? 'border-input text-muted-foreground' : FILLED)}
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
        className={cn(ROUND, ready ? FILLED : IDLE)}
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
function DeliverButton({ submit, ready }: { submit: SubmitComposition; ready: boolean }) {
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
        disabled={!ready}
        onClick={() => submit(preferred)}
        className={cn(ROUND, ready ? FILLED : IDLE)}
      >
        <ArrowUpIcon className="size-4" />
      </InputGroupButton>
    </ComposerHint>
  );
}

/** ⌘. for the composer `stop` belongs to, whether or not its Stop button shows. */
export function StopShortcut({ stop }: { stop: ComposerStop }) {
  const anchor = useRef<HTMLSpanElement>(null);
  useStopShortcut(anchor, () => stop.stop(anchor.current), stop.running);
  return <span ref={anchor} hidden />;
}

export function SendControls({
  submit,
  pending = false,
  bridge = null,
}: {
  submit: SubmitComposition;
  pending?: boolean;
  bridge?: LexicalComposerBridge | null;
}) {
  const hasBotMention = useHasBotMention(bridge);
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const hasDraft = useHasDraft();
  const canSubmit = useCanSubmit();
  const stop = useComposerStop();

  return (
    <div className="flex shrink-0 items-center">
      <StopShortcut stop={stop} />
      {stop.stopping || (stop.available && !hasDraft) ? (
        // Stopping shows until the turn ends, draft or not; Stop itself needs an empty draft.
        <StopButton stop={stop} />
      ) : isRunning && !hasBotMention ? (
        <DeliverButton submit={submit} ready={canSubmit && !pending} />
      ) : (
        // With sub-agents alone, a new message starts a turn: plain Send.
        <SendButton ready={canSubmit && !pending} />
      )}
    </div>
  );
}
