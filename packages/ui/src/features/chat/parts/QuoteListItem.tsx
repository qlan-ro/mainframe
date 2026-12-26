import { Hint } from '@/components/ui/hint';
import { createContext, useContext, type KeyboardEvent } from 'react';
import { Quote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useQuoteMessage } from '../messages/use-quote-message';
import { useMessageSelector } from '../view-model/message-data';
import { quoteSource } from '../thread/quote-source';

export const ReplyList = createContext(false);
export const OrderedList = createContext(false);

function move(event: KeyboardEvent<HTMLButtonElement>) {
  const offset = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!offset) return;
  event.preventDefault();
  const buttons = Array.from(
    event.currentTarget.closest('ol')!.querySelectorAll<HTMLButtonElement>(':scope > li > button[data-quote-item]'),
  );
  buttons[buttons.indexOf(event.currentTarget) + offset]?.focus();
}

export function QuoteListItem() {
  const quote = useQuoteMessage();
  const source = useMessageSelector((message) => quoteSource(message));
  return (
    <Hint label="Quote in reply">
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        data-testid="chat-quote-list-item"
        data-quote-item=""
        aria-label="Quote in reply"
        // Only the first is laid out while hidden: Tab enters the list there, and the arrow keys reach the rest.
        className="absolute top-0 right-0 hidden opacity-0 group-focus-within/points:inline-flex group-hover/point:inline-flex group-hover/point:opacity-100 focus-visible:opacity-100 focus-visible:focus-line pointer-coarse:inline-flex pointer-coarse:opacity-100 [li:first-child>&]:inline-flex"
        onKeyDown={move}
        onClick={(event) => {
          const item = event.currentTarget.parentElement!;
          const text = item.innerText ?? item.textContent;
          if (text?.trim()) quote(text.trim(), source);
        }}
      >
        <Quote />
      </Button>
    </Hint>
  );
}

export function useQuotableItem() {
  const reply = useContext(ReplyList);
  const ordered = useContext(OrderedList);
  return reply && ordered;
}
