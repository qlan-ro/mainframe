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
import { useAuiState } from '@assistant-ui/react';
import { ArrowUpIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { useHasBotMention, type LexicalComposerBridge } from '../lexical/lexical-bridge';
import { ComposerHint } from '../composer-card-context';
import { useCanSubmit, useHasDraft, type SubmitComposition } from '../segments/use-submit-composition';
import { alternateEnterLabel, otherDelivery } from './delivery-hint';
import { useCanSteer, useEnterMode } from './use-enter-mode';
import { useComposerStop } from './use-stop';
import { useWaitsOnAnswer } from './use-waits-on-answer';

import { SendButton, ROUND, FILLED, IDLE } from './SendButton';
import { StopButton, StopShortcut } from './StopButton';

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
  const waiting = useWaitsOnAnswer();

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
        <SendButton
          ready={canSubmit && !pending}
          label={waiting && !hasBotMention ? DELIVERY_LABEL.queue : undefined}
        />
      )}
    </div>
  );
}
