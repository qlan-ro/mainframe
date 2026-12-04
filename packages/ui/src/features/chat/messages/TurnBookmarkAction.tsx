import { BookmarkIcon } from 'lucide-react';
import { ActionBarMorePrimitive } from '@assistant-ui/react';
import { useBookmarks } from '@/features/turn-bookmarks/use-bookmarks';
import { useMessageSelector, useThreadMessagesSelector } from '../view-model/message-data';
import { messageMeta } from '../view-model/transcript-message';
import { ActionIconButton } from './action-icon-button';
import { useTranscriptScope } from './turn/transcript-scope';

export function useTurnBookmarkAction() {
  const scope = useTranscriptScope();
  const turnId = useMessageSelector((message) => messageMeta(message)?.turn?.id);
  const messageId = turnId?.startsWith('turn:') ? turnId.slice(5) : undefined;
  const first = useThreadMessagesSelector((messages) =>
    messageId ? messages.find((message) => message.id === messageId) : undefined,
  );
  const text = first?.content
    .find((part) => part.type === 'text')
    ?.text.trim()
    .replace(/\s+/g, ' ');
  const bookmark = messageId && {
    messageId,
    excerpt: text ? Array.from(text).slice(0, 180).join('') : 'Bookmarked turn',
    turnTime: first?.createdAt?.getTime() ?? 0,
  };
  const bookmarks = useBookmarks(bookmark && !scope.ancestors.length && !scope.subagentId ? scope.chatId : undefined);
  if (!bookmark || !bookmarks.ready) return undefined;
  const pressed = bookmarks.rows.some((row) => row.messageId === bookmark.messageId);
  return {
    pressed,
    label: pressed ? 'Remove turn bookmark' : 'Bookmark turn',
    disabled: bookmarks.pending.has(bookmark.messageId) || (!pressed && !first),
    toggle: () => void bookmarks.change(bookmark, !pressed),
  };
}

type BookmarkAction = NonNullable<ReturnType<typeof useTurnBookmarkAction>>;

export function TurnBookmarkButton({ action }: { action: BookmarkAction }) {
  return (
    <ActionIconButton
      tooltip={action.label}
      aria-label="Bookmark turn"
      aria-pressed={action.pressed}
      data-testid="chat-turn-bookmark"
      disabled={action.disabled}
      onClick={action.toggle}
    >
      <BookmarkIcon fill={action.pressed ? 'currentColor' : 'none'} />
    </ActionIconButton>
  );
}

export function TurnBookmarkMenuItem({ action, className }: { action: BookmarkAction; className: string }) {
  return (
    <ActionBarMorePrimitive.Item
      className={className}
      data-testid="chat-turn-bookmark-menu"
      disabled={action.disabled}
      onSelect={action.toggle}
    >
      <BookmarkIcon fill={action.pressed ? 'currentColor' : 'none'} />
      {action.label}
    </ActionBarMorePrimitive.Item>
  );
}
