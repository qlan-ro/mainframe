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
import { Fragment, useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ArrowUpIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { useHasBotMention, type LexicalComposerBridge } from '../lexical/lexical-bridge';
import { ComposerHint } from '../composer-card-context';
import { useHasDraft, useSendBlock, type SubmitComposition } from '../segments/use-submit-composition';
import { deliveries, runningHint } from './delivery-hint';
import { useCanSteer, useEnterMode } from './use-enter-mode';
import { useComposerStop } from './use-stop';
import { useWaitsOnAnswer } from './use-waits-on-answer';

import { SendButton, ROUND, FILLED, IDLE } from './SendButton';
import { StopButton, StopShortcut } from './StopButton';

const DELIVERY_LABEL = { queue: 'Send when the agent finishes', steer: 'Send now' } as const;

function DeliverButton({ submit, ready, reason }: { submit: SubmitComposition; ready: boolean; reason?: string }) {
  const preferred = useEnterMode();
  const canSteer = useCanSteer();
  const ways = deliveries(preferred, canSteer, isMacPlatform());
  return (
    <ComposerHint
      label={
        <span className="grid grid-cols-[1fr_auto] gap-x-5 gap-y-1">
          {ways.map(({ mode, label, keys }) => (
            <Fragment key={mode}>
              <span>{label}</span>
              <span className="text-right opacity-75">{keys}</span>
            </Fragment>
          ))}
        </span>
      }
    >
      <InputGroupButton
        size="sm"
        type="button"
        data-testid="chat-composer-send-running"
        data-mode={preferred}
        aria-label={DELIVERY_LABEL[preferred]}
        aria-keyshortcuts="Enter"
        aria-description={canSteer ? runningHint(preferred, canSteer, isMacPlatform()).split(' · ')[1] : undefined}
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
  const isRunning = useAuiState((s) => s.thread.isRunning);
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
      ) : isRunning && !hasBotMention ? (
        <DeliverButton submit={submit} ready={ready} reason={reason} />
      ) : (
        // With sub-agents alone, a new message starts a turn: plain Send.
        <SendButton
          ready={ready}
          reason={reason}
          label={waiting && !hasBotMention ? DELIVERY_LABEL.queue : undefined}
        />
      )}
    </div>
  );
}
