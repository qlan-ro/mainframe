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
import { useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ArrowUpIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { useHasBotMention, type LexicalComposerBridge } from '../lexical/lexical-bridge';
import { ComposerHint } from '../composer-card-context';
import { useCanSubmit, useHasDraft, type SubmitComposition } from '../segments/use-submit-composition';
import { runningHint } from './delivery-hint';
import { useCanSteer, useEnterMode } from './use-enter-mode';
import { useComposerStop } from './use-stop';
import { useWaitsOnAnswer } from './use-waits-on-answer';

import { SendButton, ROUND, FILLED, IDLE } from './SendButton';
import { StopButton, StopShortcut } from './StopButton';

const DELIVERY_LABEL = { queue: 'Send when the agent finishes', steer: 'Send now' } as const;

function DeliverButton({ submit, ready }: { submit: SubmitComposition; ready: boolean }) {
  const preferred = useEnterMode();
  const canSteer = useCanSteer();
  const hint = runningHint(preferred, canSteer, isMacPlatform());
  return (
    <ComposerHint label={hint}>
      <InputGroupButton
        size="sm"
        type="button"
        data-testid="chat-composer-send-running"
        data-mode={preferred}
        aria-label={DELIVERY_LABEL[preferred]}
        aria-keyshortcuts="Enter"
        aria-description={canSteer ? hint.split(' · ')[1] : undefined}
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
  live,
  submit,
  pending = false,
  bridge = null,
}: {
  live?: React.ReactNode;
  submit: SubmitComposition;
  pending?: boolean;
  bridge?: LexicalComposerBridge | null;
}) {
  const [guard, setGuard] = useState(false);
  useEffect(() => {
    if (!guard) return;
    const timer = setTimeout(() => setGuard(false), 1000);
    return () => clearTimeout(timer);
  }, [guard]);
  const hasBotMention = useHasBotMention(bridge);
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const hasDraft = useHasDraft();
  const canSubmit = useCanSubmit();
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
      {guard && !hasDraft && !stop.stopping ? (
        <SendButton ready={false} />
      ) : stop.stopping || (stop.available && !hasDraft) ? (
        // Stopping shows until the turn ends, draft or not; Stop itself needs an empty draft.
        <StopButton stop={stop} />
      ) : !hasDraft && live ? (
        live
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
