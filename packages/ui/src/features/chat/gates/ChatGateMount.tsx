import { DelegatedGateProbes } from './DelegatedGateProbes';
import { GateCard } from './GateCard';
import { GateSlot, useReplyOnce } from './GateSlot';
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
function FrontGate({ gate, more }: { gate: PendingGate; more: number }) {
  const reply = useReplyOnce(gate.reply);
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

export function ChatGateMount() {
  const { front, more } = useGateQueue();
  return (
    <>
      <DelegatedGateProbes />
      {front && (
        // Keyed by request: the next one starts at its top, with nothing chosen, and arms itself.
        <GateSlot key={front.key} question={front.entry.request.toolName === 'AskUserQuestion'}>
          <FrontGate gate={front} more={more} />
        </GateSlot>
      )}
    </>
  );
}
