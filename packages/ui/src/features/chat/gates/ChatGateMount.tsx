import { useState } from 'react';
import { typedJustNow, useWrittenIn } from '../composer/writing';
import { DelegatedGateProbes } from './DelegatedGateProbes';
import { GateCard } from './GateCard';
import { GateSlot, useReplyOnce } from './GateSlot';
import type { AnswerListener } from './gate-types';
import { RequestLine } from './RequestLine';
import { useBackToMessage } from './use-gate-focus';
import { useGateQueue, type GateQueue, type PendingGate } from './use-gate-queue';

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
  onSent: () => void;
}

function FrontGate({ gate, more, onAnswered, onSent }: FrontGateProps) {
  const reply = useReplyOnce(async (...answer) => {
    await gate.reply(...answer);
    onAnswered?.(gate.entry, ...answer);
    onSent();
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

/** A request that came in the middle of a message is one line, until Answer is pressed or the message is gone. */
function useOneLine({ front, chatId = '' }: GateQueue, inChat: boolean) {
  const written = useWrittenIn((chats) => chats.has(chatId));
  const [seen, setSeen] = useState<{ key?: string; line: boolean }>({ line: false });
  const key = front?.key;
  if (seen.key !== key) {
    setSeen({ key, line: !inChat && key !== undefined && written && typedJustNow(chatId) });
  } else if (seen.line && !written) setSeen({ key, line: false });
  return { line: seen.key === key && seen.line && written, open: () => setSeen({ key, line: false }) };
}

/** `onAnswered`: the gate stands in the chat itself, which keeps a line of what was answered. */
export function ChatGateMount({ onAnswered }: { onAnswered?: AnswerListener }) {
  const queue = useGateQueue();
  const { front, more } = queue;
  const { line, open } = useOneLine(queue, onAnswered !== undefined);
  const [asked, setAsked] = useState<string>();
  const backToMessage = useBackToMessage();
  return (
    <>
      <DelegatedGateProbes />
      {front && line && (
        <RequestLine
          gate={front}
          more={more}
          onAnswer={() => {
            setAsked(front.key);
            open();
          }}
        />
      )}
      {front && !line && (
        // Keyed by request: the next one starts at its top, with nothing chosen, and arms itself.
        <GateSlot
          key={front.key}
          takesFocus={asked === front.key}
          question={front.entry.request.toolName === 'AskUserQuestion'}
          inChat={onAnswered !== undefined}
          wide={front.entry.request.toolName === 'ExitPlanMode'}
        >
          <FrontGate gate={front} more={more} onAnswered={onAnswered} onSent={backToMessage} />
        </GateSlot>
      )}
    </>
  );
}
