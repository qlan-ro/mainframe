import { Children, isValidElement, type ContextType, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { MoreHorizontalIcon } from 'lucide-react';
import type { NativeMessageActions } from './native-message-actions';
import { useLongPress } from '@/lib/ui/use-long-press';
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

export function plainReply(markdown: string) {
  return markdownText(Markdown({ children: markdown, remarkPlugins: [remarkGfm, remarkBreaks] })).trim();
}

function markdownText(nodes: ReactNode): string {
  return Children.toArray(nodes)
    .map((node) => {
      if (typeof node === 'string') return node;
      if (!isValidElement<{ children?: ReactNode; alt?: string; start?: number }>(node)) return '';
      if (node.type === 'br') return '\n';
      if (node.type === 'img') return node.props.alt ?? '';
      const { children, start } = node.props;
      if (node.type === 'tr') {
        return Children.toArray(children).map(markdownText).join('\t') + '\n';
      }
      if (node.type === 'ol') return orderedListText(children, start ?? 1);
      return markdownText(children);
    })
    .join('');
}

function orderedListText(children: ReactNode, start: number): string {
  return Children.toArray(children)
    .filter((child) => isValidElement(child) && child.type === 'li')
    .map((item, index) => `${start + index}. ${markdownText(item).trim()}`)
    .join('\n');
}
