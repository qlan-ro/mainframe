'use client';

/**
 * The composer's right end (C8, C9): one button. Stop while something runs
 * and the draft is empty; otherwise the send action, ↑ into running work.
 * ⌘. stops either way.
 *
 * The draft hooks are subscribed HERE, not in `Composer`: they read the live
 * draft text, so hoisting them would re-render the whole composer on every
 * keystroke.
 */
import { useEffect, useState } from 'react';
import { ArrowUpIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { useHasBotMention, type LexicalComposerBridge } from '../lexical/lexical-bridge';
import { ComposerHint } from '../composer-card-context';
import { useHasDraft, useSendBlock, type SubmitComposition } from './use-submit-composition';
import { deliveries, deliveryLabel, runningHint, type BusyWith } from './delivery-hint';
import { useBusyWith } from './use-busy-with';
import { useCanSteer, useEnterMode } from './use-enter-mode';
import { useComposerStop } from './use-stop';
import { useWaitsOnAnswer } from './use-waits-on-answer';

import { SendWays } from './SendWays';
import { SendButton, ROUND, FILLED, IDLE } from './SendButton';
import { StopButton, StopShortcut } from './StopButton';

interface DeliverButtonProps {
  busy: BusyWith;
  submit: SubmitComposition;
  ready: boolean;
  reason?: string;
}

function DeliverButton({ busy, submit, ready, reason }: DeliverButtonProps) {
  const preferred = useEnterMode();
  const canSteer = useCanSteer();
  const ways = deliveries(preferred, canSteer, isMacPlatform(), busy);
  const other = canSteer ? runningHint(preferred, canSteer, isMacPlatform(), busy).split(' · ')[1] : undefined;
  return (
    <ComposerHint label={<SendWays ways={ways} side />}>
      <InputGroupButton
        size="sm"
        type="button"
        data-testid="chat-composer-send-running"
        data-mode={preferred}
        aria-label={deliveryLabel(preferred, busy)}
        aria-keyshortcuts="Enter"
        aria-description={other}
        disabled={!ready}
        disabledReason={reason}
        onClick={() => submit(preferred)}
        className={cn(ROUND, ready ? FILLED : IDLE)}
      >
        <ArrowUpIcon className="size-4" />
      </InputGroupButton>
    </ComposerHint>
  );
}

export function SendControls({
  live,
  instead,
  submit,
  pending = false,
  needsProject = false,
  bridge = null,
}: {
  live?: React.ReactNode;
  /** Takes the round button's place, whatever the turn does. */
  instead?: React.ReactNode;
  submit: SubmitComposition;
  pending?: boolean;
  needsProject?: boolean;
  bridge?: LexicalComposerBridge | null;
}) {
  const [guard, setGuard] = useState(false);
  useEffect(() => {
    if (!guard) return;
    const timer = setTimeout(() => setGuard(false), 1000);
    return () => clearTimeout(timer);
  }, [guard]);
  const hasBotMention = useHasBotMention(bridge);
  const busy = useBusyWith();
  const hasDraft = useHasDraft();
  const block = useSendBlock();
  const reason = needsProject ? 'Choose a project first' : block;
  const ready = !reason && !pending;
  const stop = useComposerStop();
  const waiting = useWaitsOnAnswer();

  return (
    <div
      className="flex shrink-0 items-center"
      onClickCapture={(event) => {
        if (
          (event.target as Element).closest(
            '[data-testid="chat-composer-send"],[data-testid="chat-composer-send-running"]',
          )
        )
          setGuard(true);
      }}
    >
      <StopShortcut stop={stop} />
      {instead ? (
        instead
      ) : guard && !hasDraft && !stop.stopping ? (
        <SendButton ready={false} reason={reason} />
      ) : stop.stopping || (stop.available && !hasDraft) ? (
        // Stopping shows until the turn ends, draft or not; Stop itself needs an empty draft.
        <StopButton stop={stop} />
      ) : !hasDraft && live ? (
        live
      ) : busy && !hasBotMention ? (
        <DeliverButton busy={busy} submit={submit} ready={ready} reason={reason} />
      ) : (
        <SendButton
          ready={ready}
          reason={reason}
          side={!hasBotMention}
          label={waiting && !hasBotMention ? deliveryLabel('queue', 'turn') : undefined}
        />
      )}
    </div>
  );
}
