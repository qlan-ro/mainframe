/**
 * The stand-in for a reply that has not begun (`view-model/placeholder.ts`). On the plain list, while nothing of
 * the turn has come back yet, it draws what the turn's work row will: a spinner and what the turn is doing
 * (Thinking, Compacting, the reconnect count), so a message that was sent is seen to be worked on at once. Once the
 * turn has said or done anything, its own rows say so and the stand-in draws nothing.
 *
 * It lines up with the work row that takes its place (`WorkHeader`, under the final message's top padding), so the
 * swap moves nothing but the words. Never zero-height: the virtualized list can't measure such a row.
 */
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { statusAnchorId } from '../../thread/turn-phase';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import { Spinner } from './RowGlyph';
import { useWorkPhase } from './use-work-phase';

/** Nothing of the turn has come back: the newest message that is not a queued prompt is still the viewer's. */
function useAwaitingReply(): boolean {
  const owned = useTranscriptScroll()?.owned === true;
  return useThreadMessagesSelector((messages) => {
    if (!owned) return false;
    const anchor = statusAnchorId(messages);
    return messages.find((message) => message.id === anchor)?.role === 'user';
  });
}

export function ReplyPending({ messageId }: { messageId: string }) {
  const awaiting = useAwaitingReply();
  const phase = useWorkPhase(awaiting);
  if (!awaiting)
    return <div data-testid="chat-reply-placeholder" data-message-id={messageId} aria-hidden className="h-px" />;
  return (
    <div data-testid="chat-reply-placeholder" data-message-id={messageId} className="pt-3">
      <div
        role="status"
        data-testid="chat-reply-pending"
        className="flex min-h-7 min-w-0 items-center gap-2 px-1 text-sm/[22px]"
      >
        <span className="grid size-4 shrink-0 place-items-center">
          <Spinner className="size-[13px]" />
        </span>
        <span className="shrink-0 font-medium text-(--mf-tr-ink)">{phase}</span>
      </div>
    </div>
  );
}
