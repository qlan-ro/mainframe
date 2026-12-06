import {
  Children,
  isValidElement,
  useEffect,
  useRef,
  type ContextType,
  type PointerEvent,
  type ReactNode,
} from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { MoreHorizontalIcon } from 'lucide-react';
import type { NativeMessageActions } from './native-message-actions';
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
  const pressEvents = useMessagePress(open);
  return (
    <button
      type="button"
      aria-label="Message actions"
      data-testid="chat-native-message-actions"
      className="inline-flex min-h-11 min-w-11 items-center justify-center text-muted-foreground"
      {...pressEvents}
    >
      <MoreHorizontalIcon size={18} />
    </button>
  );
}

function plainReply(markdown: string) {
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

function useMessagePress(open: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      cancel();
      held.current = false;
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        held.current = true;
        open();
      }, 500);
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      if (Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancel();
    },
    onContextMenu(event: React.MouseEvent<HTMLButtonElement>) {
      event.preventDefault();
    },
    onClick(event: React.MouseEvent<HTMLButtonElement>) {
      if (!held.current || event.detail === 0) open();
      held.current = false;
    },
  };
}
