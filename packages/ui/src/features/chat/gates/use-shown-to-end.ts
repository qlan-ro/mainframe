'use client';

import { useLayoutEffect, useState, type RefObject } from 'react';
import { useTranscriptScroll } from '../thread/transcript-scroll-context';

/** A block of what is allowed. Its element carries `data-allowed-part` with the id. */
export interface AllowedPart {
  id: string;
  /** "the command": what the button names. */
  name: string;
  text: string;
}

export interface ShownToEnd {
  /** Some end has not been in view. */
  locked: boolean;
  /** The first part whose end has been looked for and is out of view. */
  rest: AllowedPart | undefined;
  /** Scrolls to the end and reports whether it became visible. */
  showRest: () => boolean;
  confirmRest: (part: AllowedPart) => void;
}

/** Kept in view above the end of a part when the scroll goes on to the next. */
const CONTEXT_PX = 56;
/** The edge of a chat fades: an end that is scrolled to stays clear of it. */
const FADE_PX = 16;

interface View {
  top: number;
  bottom: number;
}

/** What scrolls the parts, and how far down it can show them. */
interface Scroller extends View {
  element: Element;
  end: number;
}

/** The chat a card stands in and scrolls with; null for a slot above the composer, which scrolls by itself. */
const chatOf = (slot: Element) =>
  slot.closest('[data-chat-footer]') ? null : slot.closest<HTMLElement>('[data-mf-chat-thread]');

function chatView(chat: HTMLElement): View {
  const { top, bottom } = chat.getBoundingClientRect();
  return { top, bottom: bottom - (chat.querySelector<HTMLElement>('[data-chat-footer]')?.offsetHeight ?? 0) };
}

/** A part that scrolls by itself shows only what is inside its own box. */
function viewThrough(part: HTMLElement, view: View): View {
  if (!part.hasAttribute('data-part-scrolls')) return view;
  const box = part.getBoundingClientRect();
  return { top: Math.max(view.top, box.top), bottom: Math.min(view.bottom, box.bottom) };
}

/** What shows of the gate: its slot, down to the answers in it, as far as its chat shows it. Null outside a slot. */
function viewOf(gate: HTMLElement): View | null {
  const slot = gate.closest('[data-chat-gate]');
  const answers = gate.querySelector('[data-gate-answers]');
  if (!slot || !answers) return null;
  const box = slot.getBoundingClientRect();
  const bottom = Math.min(box.bottom, answers.getBoundingClientRect().top);
  const chat = chatOf(slot);
  if (!chat) return { top: box.top, bottom };
  const seen = chatView(chat);
  return { top: Math.max(box.top, seen.top), bottom: Math.min(bottom, seen.bottom) };
}

function scrollerOf(gate: HTMLElement, view: View, last: HTMLElement): Scroller | null {
  const slot = gate.closest('[data-chat-gate]');
  if (!slot) return null;
  const chat = chatOf(slot);
  if (!chat) return { element: slot, ...view, end: last.getBoundingClientRect().bottom };
  const { top, bottom } = chatView(chat);
  return { element: chat, top, bottom: bottom - FADE_PX, end: slot.getBoundingClientRect().bottom };
}

const partElement = (gate: HTMLElement, id: string) => gate.querySelector<HTMLElement>(`[data-allowed-part="${id}"]`);

export function lastLine(element: HTMLElement): { top: number; bottom: number } | undefined {
  const box = element.getBoundingClientRect();
  if (!box.height || !box.width) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  const rects = range.getClientRects?.();
  if (!rects) return;
  const lines = Array.from(rects).filter((rect) => rect.height > 0);
  return lines[lines.length - 1];
}

function endInView(element: HTMLElement | null, view: View): boolean {
  const line = element && lastLine(element);
  if (!line) return false;
  const { top, bottom } = viewThrough(element, view);
  return line.top >= top - 1 && line.bottom <= bottom + 1;
}

/** The end of `part` into view, and as much of what follows as leaves it there. */
function scrollToEnd({ element, top, bottom, end: follows }: Scroller, part: HTMLElement): void {
  if (part.hasAttribute('data-part-scrolls')) {
    part.scrollTop += (lastLine(part)?.bottom ?? 0) - part.getBoundingClientRect().bottom;
  }
  const end = lastLine(part)?.bottom ?? part.getBoundingClientRect().bottom;
  element.scrollTop += Math.max(end - bottom, Math.min(follows - bottom, end - top - CONTEXT_PX));
}

const union = (a: ReadonlySet<string>, b: readonly string[]): ReadonlySet<string> =>
  b.every((key) => a.has(key)) ? a : new Set([...a, ...b]);

export function useShownToEnd(
  gateRef: RefObject<HTMLElement | null>,
  requestId: string,
  parts: readonly AllowedPart[],
): ShownToEnd {
  const transcript = useTranscriptScroll();
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set());
  // The button takes room itself: it waits until the gate was measured without it.
  const [lookedFor, setLookedFor] = useState<ReadonlySet<string>>(() => new Set());
  const keyOf = (part: AllowedPart) => `${requestId}\n${part.id}\n${part.text}`;
  const unshown = parts.filter((part) => !shown.has(keyOf(part)));
  const unshownKeys = unshown.map(keyOf);

  /** Counts every end in view, and `also`, as shown. The last one takes the focus the button loses. */
  const countShown = (also?: AllowedPart) => {
    const gate = gateRef.current;
    if (!gate) return;
    const view = viewOf(gate);
    const now = unshown.filter((part) => part === also || (view && endInView(partElement(gate, part.id), view)));
    if (now.length === 0) return;
    const button = gate.querySelector('[data-gate-show-rest]');
    if (now.length === unshown.length && button && button === document.activeElement) {
      partElement(gate, now[now.length - 1]!.id)?.focus({ preventScroll: true });
    }
    setShown((prev) => union(prev, now.map(keyOf)));
  };

  useLayoutEffect(() => {
    const gate = gateRef.current;
    if (!gate || unshown.length === 0) return;
    const measure = () => countShown();
    measure();
    setLookedFor((prev) => union(prev, unshownKeys));
    const slot = gate.closest('[data-chat-gate]');
    const chat = slot && chatOf(slot);
    const scrolls = chat ?? slot;
    // `scroll` does not bubble: capture hears a part that scrolls by itself too.
    scrolls?.addEventListener('scroll', measure, { capture: true, passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (slot) observer?.observe(slot);
    if (chat) observer?.observe(chat);
    observer?.observe(gate);
    for (const part of unshown) {
      const element = partElement(gate, part.id);
      if (element) observer?.observe(element);
    }
    window.addEventListener('resize', measure);
    return () => {
      scrolls?.removeEventListener('scroll', measure, { capture: true });
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
    // The keys stand for the parts: their text, their request, and what is left of them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unshownKeys.join('\n\n')]);

  const rest = unshown.find((part) => lookedFor.has(keyOf(part)));
  const showRest = () => {
    const gate = gateRef.current;
    if (!gate || !rest) return false;
    const view = viewOf(gate);
    const element = partElement(gate, rest.id);
    const last = partElement(gate, parts[parts.length - 1]!.id);
    const scroller = view && last && scrollerOf(gate, view, last);
    if (scroller && element) {
      if (!scroller.element.hasAttribute('data-chat-gate')) transcript?.leaveTail?.();
      scrollToEnd(scroller, element);
    }
    countShown();
    const after = viewOf(gate);
    return !!after && endInView(element, after);
  };
  return {
    locked: unshown.length > 0,
    rest,
    showRest,
    confirmRest: (part) => {
      const current = unshown.find((candidate) => keyOf(candidate) === keyOf(part));
      if (current) countShown(current);
    },
  };
}
