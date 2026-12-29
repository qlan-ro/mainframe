import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { Keyboard } from 'react-native';
import type { TextInputHandle } from '../../ui/text';
import { useComposerQuoteStore } from '../../../store/composer-quote';

/** Lets a closing sheet or picker give up the screen before the keyboard asks for it. */
const HANDOVER_MS = 100;

/**
 * Whoever was writing goes on writing: a sheet or picker takes the keyboard away only while it is open,
 * and a new quote brings it up. The field keeps its own cursor in between.
 */
export function useKeyboardReturn(input: RefObject<TextInputHandle | null>, takesQuotes: boolean) {
  const writing = useRef(false);
  const picking = useRef(false);
  const focus = useCallback(() => setTimeout(() => input.current?.focus(), HANDOVER_MS), [input]);

  const back = useCallback(() => {
    if (!writing.current || picking.current) return;
    writing.current = false;
    focus();
  }, [focus]);

  const leave = (wasWriting: boolean) => {
    writing.current = wasWriting;
    Keyboard.dismiss();
  };

  /** The attachment sheet closes as the picker it leads to opens, so the picker's end counts. */
  const during = (pick: () => Promise<void>) => () => {
    picking.current = true;
    void pick().finally(() => {
      picking.current = false;
      back();
    });
  };

  useEffect(() => {
    if (!takesQuotes) return;
    return useComposerQuoteStore.subscribe(({ asked }, before) => {
      if (asked !== before.asked) focus();
    });
  }, [takesQuotes, focus]);

  return { leave, back, during };
}
