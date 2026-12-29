import { DelegatedGateProbes } from './DelegatedGateProbes';
import { GateCard } from './GateCard';
import { GateSlot, useReplyOnce } from './GateSlot';
import type { AnswerListener } from './gate-types';
import { useGateQueue, type PendingGate } from './use-gate-queue';

/**
 * Renders the single pending gate (permission / question / plan) in the thread's
 * sticky footer above the composer, dispatched by `ControlRequest.toolName`.
 * Whoever asks, the session, a sub-agent or a delegated task, the oldest request
 * the turn waits on shows first, so a background agent's request never hides
 * it (G5, `useGateQueue`).
 *
 * An answered gate just unmounts: the daemon drops the answered request, so
 * the delivery re-read finds nothing to restore. An approved plan's durable
 * record is the transcript's PlanBubble, not this card.
 *
 * The asking chat's adapter is handed to `GateCard`, which keeps the gate cards
 * prop-driven: the plan gate offers the CLI's `auto` execution mode only when
 * that adapter advertises `capabilities.autoMode`.
 */
interface FrontGateProps {
  gate: PendingGate;
  more: number;
  onAnswered?: AnswerListener;
}

function FrontGate({ gate, more, onAnswered }: FrontGateProps) {
  const reply = useReplyOnce(async (...answer) => {
    await gate.reply(...answer);
    onAnswered?.(gate.entry, ...answer);
  });
  return (
    <GateCard
      entry={gate.entry}
      reply={reply}
      adapterId={gate.adapterId}
      chatId={gate.chatId}
      composerMode={gate.mode}
      context={{
        asker: gate.from?.name,
        title: gate.from?.title,
        more,
        elsewhere: gate.elsewhere,
        goesOnAt: gate.goesOnAt,
      }}
    />
  );
}

/** `onAnswered`: the gate stands in the chat itself, which keeps a line of what was answered. */
export function ChatGateMount({ onAnswered }: { onAnswered?: AnswerListener }) {
  const { front, more } = useGateQueue();
  return (
    <>
      <DelegatedGateProbes />
      {front && (
        // Keyed by request: the next one starts at its top, with nothing chosen, and arms itself.
        <GateSlot
          key={front.key}
          question={front.entry.request.toolName === 'AskUserQuestion'}
          inChat={onAnswered !== undefined}
          wide={front.entry.request.toolName === 'ExitPlanMode'}
        >
          <FrontGate gate={front} more={more} onAnswered={onAnswered} />
        </GateSlot>
      )}
    </>
  );
}
