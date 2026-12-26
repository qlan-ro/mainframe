import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMessageId, useThreadMessagesSelector } from '../view-model/message-data';
import { useTurnSelector } from './turn/turn-context';
import { cn } from '@/lib/utils';

function useLatestReply(user: boolean) {
  const id = useMessageId();
  const last = useThreadMessagesSelector((messages) => messages[messages.length - 1]?.id);
  return useTurnSelector(({ model }) => {
    if (user || !last) return false;
    const turn = model.slices.get(id)?.turnKey;
    return turn ? model.turns.get(turn)?.lastMessageId === last : id === last;
  }, false);
}

export function TouchFooter({ user, children }: { user: boolean; children: ReactNode }) {
  const latest = useLatestReply(user);
  const [shown, setShown] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = ref.current?.closest<HTMLElement>('[data-tr-message]');
    if (!row || latest) return;
    function tap(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        !(event.target instanceof Element) ||
        !event.target.closest('[data-text-part], [data-testid="chat-answer"]')
      )
        return;
      if (event.target.closest('button,a,input,summary,[role="button"]') || window.getSelection()?.toString()) return;
      setShown((value) => !value);
    }
    row.addEventListener('click', tap);
    return () => row.removeEventListener('click', tap);
  }, [latest]);
  return (
    <div
      ref={ref}
      data-testid="chat-message-footer"
      data-expanded={latest || shown}
      className={cn(
        'flex items-center gap-0.5 [&_button]:min-h-11 [&_button]:min-w-11',
        user && 'justify-end',
        !latest && !shown && 'sr-only focus-within:not-sr-only',
      )}
    >
      {children}
    </div>
  );
}
