import { useEffect, useRef, type ContextType, type PointerEvent } from 'react';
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
  const button = useRef<HTMLButtonElement>(null);
  const open = () => {
    const markdown = replyText();
    const row = button.current?.closest('[data-tr-message]');
    const text =
      Array.from(row?.querySelectorAll<HTMLElement>('.aui-md') ?? [])
        .map((part) => part.innerText)
        .filter(Boolean)
        .join('\n\n') || markdown;
    if (markdown.trim() || (bookmark && !bookmark.disabled)) {
      show({ text, markdown, bookmark: bookmark?.disabled ? undefined : bookmark });
    }
  };
  const pressEvents = useMessagePress(open);
  return (
    <button
      ref={button}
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

function useMessagePress(open: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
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
