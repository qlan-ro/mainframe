import { BookmarkIcon } from 'lucide-react';
import { ActionBarMorePrimitive } from '@assistant-ui/react';
import { useBookmarks } from '@/features/turn-bookmarks/use-bookmarks';
import { useMessageSelector, useThreadMessagesReader } from '../view-model/message-data';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { ActionIconButton } from './action-icon-button';
import { useTranscriptScope } from './turn/transcript-scope';

export function useTurnBookmarkAction() {
  const scope = useTranscriptScope();
  const turnId = useMessageSelector((message) => messageMeta(message)?.turn?.id);
  const messageId = turnId?.startsWith('turn:') ? turnId.slice(5) : undefined;
  const readMessages = useThreadMessagesReader();
  const bookmarks = useBookmarks(messageId && !scope.ancestors.length && !scope.subagentId ? scope.chatId : undefined);
  if (!messageId || !bookmarks.ready) return undefined;
  const saved = bookmarks.rows.find((row) => row.messageId === messageId);
  return {
    pressed: Boolean(saved),
    label: saved ? 'Remove turn bookmark' : 'Bookmark turn',
    disabled: bookmarks.pending.has(messageId),
    toggle: () => {
      const current = bookmarks.read();
      if (!current.ready || current.pending.has(messageId)) return;
      const savedNow = current.rows.find((row) => row.messageId === messageId);
      if (Boolean(savedNow) !== Boolean(saved)) return;
      if (savedNow) {
        void bookmarks.change(savedNow, false);
        return;
      }

      const messages = readMessages();
      if (!messages.some((message) => message.id === messageId)) return;
      const prompt = messages.find((message) => message.role === 'user' && messageMeta(message)?.turn?.id === turnId);
      const text = prompt?.content
        .find((part) => part.type === 'text')
        ?.text.trim()
        .replace(/\s+/g, ' ');
      void bookmarks.change(
        {
          messageId,
          excerpt: text ? Array.from(text).slice(0, 180).join('') : 'Bookmarked turn',
          turnTime: prompt?.createdAt?.getTime() ?? 0,
        },
        true,
      );
    },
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
