import {
  createContext,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { buttonVariants } from '@/components/ui/button';
import { ButtonTrigger } from '@/components/ui/button-reason';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import { useQuoteMessage } from '../messages/use-quote-message';
import { quoteSource } from '../thread/quote-source';
import { useMessageReader } from '../view-model/message-data';

export const ReplyList = createContext(false);
export const OrderedList = createContext(false);

const LABEL = 'Quote in reply';

// A long chat mounts one per numbered point: a constant element, with its handlers and tooltip in `useQuoteList`.
export const QUOTE_LIST_ITEM = (
  <button
    type="button"
    data-testid="chat-quote-list-item"
    data-quote-item=""
    aria-label={LABEL}
    className={cn(
      buttonVariants({ variant: 'ghost', size: 'icon-xs' }),
      // Only the first is laid out while hidden: Tab enters the list there, and the arrow keys reach the rest.
      'absolute top-0 right-0 hidden opacity-0 group-focus-within/points:inline-flex group-hover/point:inline-flex group-hover/point:opacity-100 focus-visible:opacity-100 focus-visible:focus-line pointer-coarse:inline-flex pointer-coarse:opacity-100 [li:first-child>&]:inline-flex',
    )}
  >
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
      <path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
    </svg>
  </button>
);

/** The quote button the event is on, if it is one of this list's own points and not of a list inside it. */
function pointButton(event: SyntheticEvent<HTMLOListElement>): HTMLButtonElement | null {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-quote-item]');
  return button?.parentElement?.parentElement === event.currentTarget ? button : null;
}

function move(event: KeyboardEvent<HTMLOListElement>) {
  const button = pointButton(event);
  const offset = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!button || !offset) return;
  event.preventDefault();
  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > li > button[data-quote-item]'),
  );
  buttons[buttons.indexOf(button) + offset]?.focus();
}

/** One set of handlers for all of a list's quote buttons, and a tooltip for each one pointed at or focused so far. */
export function useQuoteList() {
  const quote = useQuoteMessage();
  const readMessage = useMessageReader();
  const [reached, setReached] = useState<readonly RefObject<HTMLButtonElement>[]>([]);
  const reach = (event: PointerEvent<HTMLOListElement> | ReactFocusEvent<HTMLOListElement>) => {
    const button = pointButton(event);
    if (!button || reached.some(({ current }) => current === button)) return;
    // Mounted before the next event, so the tooltip gets the pointer's first move and press.
    flushSync(() => setReached((buttons) => [...buttons, { current: button }]));
    // This focus came before the tooltip was there to hear it.
    if (event.type === 'focus') button.dispatchEvent(new FocusEvent('focus'));
  };
  const onClick = (event: MouseEvent<HTMLOListElement>) => {
    const button = pointButton(event);
    if (!button) return;
    const item = button.parentElement!;
    const text = (item.innerText ?? item.textContent).trim();
    if (text) quote(text, quoteSource(readMessage()));
    // The tooltip closes on a press, also one from the keyboard.
    button.dispatchEvent(new FocusEvent('blur'));
  };
  const hints = reached.map((button, index) => (
    <Hint key={index} label={LABEL}>
      <ButtonTrigger button={button} />
    </Hint>
  ));
  return { handlers: { onClick, onKeyDown: move, onPointerOver: reach, onFocus: reach }, hints };
}
