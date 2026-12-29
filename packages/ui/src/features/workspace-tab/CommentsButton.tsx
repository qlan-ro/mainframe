import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MessageNotesList, useMessageComments } from '@/features/editor/inline-comments/message-notes';

/** How many comments the message holds. Opens their list. */
export function CommentsButton() {
  const { comments, thread } = useMessageComments();
  if (!thread || comments.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger
        data-testid="message-comments"
        className="shrink-0 rounded-sm hover:text-foreground focus-visible:focus-line aria-expanded:text-foreground"
      >
        {comments.length} comment{comments.length === 1 ? '' : 's'}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-96 max-w-[calc(100vw-2rem)] p-1.5"
        aria-label="Comments in your message"
        // The first comment would show its path over the next one.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.target as HTMLElement).focus();
        }}
      >
        <MessageNotesList />
      </PopoverContent>
    </Popover>
  );
}
