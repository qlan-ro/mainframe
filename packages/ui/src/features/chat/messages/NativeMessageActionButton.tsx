import type { ContextType } from 'react';
import { MoreHorizontalIcon } from 'lucide-react';
import type { NativeMessageActions } from './native-message-actions';
import { useLongPress } from '@/lib/ui/use-long-press';
import { plainReply } from './plain-reply';
import { useReplyText } from './use-reply-text';
import type { useTurnBookmarkAction } from './TurnBookmarkAction';

export function NativeMessageActionButton({
  show,
  bookmark,
}: {
  show: NonNullable<ContextType<typeof NativeMessageActions>>;
  bookmark: ReturnType<typeof useTurnBookmarkAction>;
}) {
  const replyText = useReplyText();
  const open = () => {
    const markdown = replyText();
    if (!markdown.trim() && (!bookmark || bookmark.disabled)) return;
    show({ text: plainReply(markdown), markdown, bookmark: bookmark?.disabled ? undefined : bookmark });
  };
  const hold = useLongPress(open);
  return (
    <button
      type="button"
      aria-label="Message actions"
      data-testid="chat-native-message-actions"
      className="inline-flex min-h-11 min-w-11 items-center justify-center text-muted-foreground"
      {...hold}
      onContextMenu={(event) => event.preventDefault()}
      onClick={open}
    >
      <MoreHorizontalIcon size={18} />
    </button>
  );
}
