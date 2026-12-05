import type { Chat } from '@qlan-ro/mainframe-types';
import { Text } from '../ui/text';
import { worktreeLabel } from '../../lib/worktree-label';

/** Worktree directory and branch under the chat title; renders nothing in the main checkout. */
export function ChatWorktreeLine({ chat }: { chat: Chat | undefined }) {
  const label = worktreeLabel(chat);
  if (!label) return null;
  return (
    <Text
      testID="chat-header-worktree"
      accessibilityLabel={`Worktree ${label}`}
      numberOfLines={1}
      className="text-mv-12 text-mv-text-3"
    >
      {label}
    </Text>
  );
}
