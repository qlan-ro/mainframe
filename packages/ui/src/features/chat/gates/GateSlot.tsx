import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { isTouchTranscript } from '../transcript-density';
import { useWaitingCardRef } from '../messages/bot/waiting-card';
import { focusAnswerIn } from '../composer/focus-composer';
import { GateGuard, useGateArmed } from './GateGuard';
import { GateHandle, GateLine } from './GateHandle';
import { pressNumbered, useGateKeys } from './use-gate-focus';
import type { ReplyFn } from './gate-types';
import { useGateFold } from './use-gate-fold';

/**
 * One gate, one answer: a second press on the same card must not send again.
 * A failed answer gives the gate back, and says so.
 */
export function useReplyOnce(send: ReplyFn): ReplyFn {
  const answered = useRef(false);
  return async (...args) => {
    if (answered.current) return;
    answered.current = true;
    try {
      await send(...args);
    } catch (error) {
      answered.current = false;
      console.warn('[chat/gates] answer not sent', { error });
      mfToast.error('Couldn’t send your answer', {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };
}

interface GateSlotProps {
  question?: boolean;
  /** Whole among the messages, which scroll it. */
  inChat?: boolean;
  wide?: boolean;
  /** Its Answer was pressed on the line it came as. */
  takesFocus?: boolean;
  children: ReactNode;
}

function FocusOnceArmed({ slot }: { slot: RefObject<HTMLDivElement | null> }) {
  const armed = useGateArmed();
  useEffect(() => {
    if (armed) focusAnswerIn(slot.current);
  }, [armed, slot]);
  return null;
}

/**
 * In a bot's chat (`inChat`) the card stands whole after the last message and
 * scrolls with the messages. While it is out of view, `TranscriptScrollToBottom`
 * says that it waits and leads to it (`waiting-card.tsx`).
 *
 * Everywhere else the slot is pinned above the composer so a gate never scrolls
 * out of reach: a user reading back through the transcript still sees what is
 * blocking the run. A permission or
 * plan gate is capped at 45vh. A question has no cap of its own: it may take
 * all the room above the composer that the scrollport-bounded footer allows
 * (`ThreadFooter` lets a question take the transcript strip it leaves for the
 * other gates), so three options and "Other" show whole in a 500 px window.
 * Either way the slot
 * shrinks first inside the footer, so the composer stays usable and the card
 * never sits behind it, and the slot scrolls internally at its cap. A question
 * that still overflows fades at the cut edge (`scroll-fade-y` draws a ramp only
 * where content continues). The other gates keep their answers pinned to the
 * slot's bottom edge, which a fade would cover.
 *
 * `px-1` with a matching `-mx-1` gives the card's accent ring room inside a
 * scroll container (`overflow-y-auto` computes the other axis to `auto` too)
 * while keeping the card's edges on the composer's.
 * Scrollbars are overlay thumbs (S3), so that parity holds while the slot
 * scrolls.
 *
 * A newly shown gate takes no input for half a second, and only input that began
 * on it (`GateGuard`): the press that answered the last one can't answer it too.
 * Key it by its request.
 *
 * On a phone it can be put away to one line (`useGateFold`, styled in `touch-gates.css`).
 */
export function GateSlot({
  question = false,
  inChat = false,
  wide = false,
  takesFocus = false,
  children,
}: GateSlotProps) {
  const waitingRef = useWaitingCardRef();
  const slot = useRef<HTMLDivElement>(null);
  const { folded, head, fold, unfold, pull } = useGateFold(slot);
  const keys = useGateKeys();
  const touch = isTouchTranscript() && !inChat;
  const again = `Show the ${question ? 'question' : 'request'} again`;
  return (
    <div
      ref={inChat ? waitingRef : slot}
      {...(touch && pull)}
      {...keys}
      data-gate-folded={folded || undefined}
      onKeyDown={folded ? undefined : pressNumbered}
      data-testid="chat-thread-gate-slot"
      // Where an Activity row that needs you moves focus (`session-panel/activity-source`).
      data-chat-gate
      role="group"
      aria-label="Pending request"
      // `ThreadFooter` gives a pending question more room.
      data-gate-kind={question ? 'question' : undefined}
      className={cn(
        'group/gate',
        inChat
          ? ['mf-bot-request -ml-(--mf-tr-outset)', !wide && 'max-w-90']
          : '-mx-1 mb-2 min-h-[min(6rem,45vh)] shrink-[100] overflow-y-auto px-1 py-1',
        // A 40 px ramp, at full depth until the first 16 px of scroll: a short overflow still reads as cut.
        !inChat &&
          (question ? 'scroll-fade-y [--scroll-fade-reveal:1rem] [--scroll-fade-size:2.5rem]' : 'max-h-[45vh]'),
      )}
    >
      <GateGuard>
        {takesFocus && <FocusOnceArmed slot={slot} />}
        {touch ? (
          <div className="relative">
            {folded ? (
              <GateLine label={head ? `${again}: ${head}` : again} onUnfold={unfold} />
            ) : (
              <GateHandle onFold={fold} />
            )}
            <div inert={folded}>{children}</div>
          </div>
        ) : (
          children
        )}
      </GateGuard>
    </div>
  );
}
