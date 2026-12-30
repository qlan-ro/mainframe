/** Where the keyboard goes around a request: a number answers it, and after the answer the cursor is back in the message. */
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { focusComposerOf } from '../composer/focus-composer';

const isField = (target: EventTarget) =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, [role=radio]'));

/** 1, 2 and 3 press the answers in the order they stand. A question picks its own numbers. */
export function pressNumbered(event: KeyboardEvent<HTMLElement>): void {
  // React also bubbles keys here from the dialogs the card opens, where no number shows.
  if (!event.currentTarget.contains(event.target as Node)) return;
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || isField(event.target)) return;
  if (!/^[1-9]$/.test(event.key)) return;
  const answers = event.currentTarget.querySelectorAll<HTMLButtonElement>(
    '[data-gate-actions] > button:not([data-gate-show-rest])',
  );
  const answer = answers[Number(event.key) - 1];
  if (!answer) return;
  event.preventDefault();
  answer.click();
}

/**
 * Whether the answers show their numbers: while the keyboard is on the request.
 * Nothing changes during a press, which would move the button away from under the pointer.
 */
export function useGateKeys() {
  const [keys, setKeys] = useState(false);
  const pressed = useRef(false);
  return {
    'data-gate-keys': keys || undefined,
    onPointerDownCapture: ({ currentTarget }: PointerEvent<HTMLElement>) => {
      if (pressed.current) return;
      pressed.current = true;
      const press = new AbortController();
      const release = () => {
        press.abort();
        // The click comes right after the release.
        setTimeout(() => {
          pressed.current = false;
          if (!currentTarget.contains(document.activeElement)) setKeys(false);
        });
      };
      window.addEventListener('pointerup', release, { signal: press.signal });
      window.addEventListener('pointercancel', release, { signal: press.signal });
    },
    onFocus: ({ currentTarget, target }: FocusEvent<HTMLElement>) => {
      // React also bubbles focus here from the dialogs the card opens.
      if (!pressed.current && currentTarget.contains(target)) setKeys(true);
    },
    onBlur: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
      if (!pressed.current && !currentTarget.contains(relatedTarget)) setKeys(false);
    },
  };
}

/** After the answer, once no key is held: a key still down would type or send. A focus that went elsewhere stays there. */
export function useBackToMessage(): () => void {
  const held = useRef(false);
  const home = useRef<Element>(document.body);
  const due = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    // WebKit does not focus a pressed button, so where the press was says which chat it is.
    const press = ({ target }: Event) => {
      const gate = target instanceof Element ? target.closest('[data-chat-gate]') : null;
      if (gate) home.current = gate.closest('[data-conversation-tab]') ?? document.body;
    };
    const down = (event: Event) => {
      held.current = true;
      press(event);
    };
    const up = () => {
      held.current = false;
      due.current?.();
      due.current = undefined;
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, []);
  return () => {
    const back = () => {
      const { activeElement } = document;
      if (activeElement === document.body || activeElement?.closest('[data-chat-gate]')) focusComposerOf(home.current);
    };
    if (held.current) due.current = back;
    else back();
  };
}
