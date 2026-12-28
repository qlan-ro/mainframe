import { useContext, type RefCallback } from 'react';
import { ReadingBar } from '@/features/voice/ReadingBar';
import { VisitContext } from '@/lib/ui/put-away';
import { ChatGateMount } from '../gates/ChatGateMount';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { ThreadComposerContext } from './thread-composer-context';
import type { ChatThreadVariant } from './TranscriptThread';

export function ThreadFooter({
  variant,
  readOnly,
  footerRef,
  sticky = true,
}: {
  variant: ChatThreadVariant;
  readOnly: boolean;
  footerRef: RefCallback<HTMLDivElement>;
  /** Inside the scroller (today's list) the footer sticks to its bottom; the plain list puts it below the scroller. */
  sticky?: boolean;
}) {
  const ThreadComposer = useContext(ThreadComposerContext);
  const threadId = useActiveThreadId();
  const visit = useContext(VisitContext);
  if (!visit) return null;
  // A plain div, not `ThreadPrimitive.ViewportFooter`: from 0.15.38 aui counts a
  // registered footer's height as "at bottom", which hid the scroll-to-bottom
  // button until the reader was a whole composer-height up.
  return (
    <div
      // The message box, its menus and a pending question start fresh each time the chat comes back.
      key={visit.count}
      ref={footerRef}
      // The footer leaves a strip of transcript above it; a pending question may take that
      // strip too, so a short window still shows it whole (ChatGateMount).
      className={`flex max-h-[calc(100cqh-2rem)] shrink-0 flex-col bg-background has-data-[gate-kind=question]:max-h-[100cqh]${sticky ? ' sticky bottom-0 mt-auto' : ''}`}
    >
      <div
        data-testid="chat-thread-footer"
        data-chat-footer
        className={`mx-auto flex w-[calc(100%-0.5rem)] min-h-0 max-w-(--mf-transcript-width) flex-col px-5 ${ThreadComposer ? 'pb-4' : 'has-[*]:pb-4'}`}
      >
        {threadId && <ReadingBar place={threadId} />}
        <ChatGateMount />
        {ThreadComposer && <ThreadComposer variant={variant} readOnly={readOnly} />}
      </div>
    </div>
  );
}
