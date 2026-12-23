/**
 * Takes the person from an issue in the footer to the step or trigger it is
 * about. The card with that key opens itself and focuses its first empty part.
 */
import { createContext, useContext, useEffect, useRef, type RefObject } from 'react';
import type { ValidationIssue } from '../domain/validate';

/** A new object per click, so the same link works twice. */
export interface IssueFocusRequest {
  key: string;
}

export const IssueFocusContext = createContext<IssueFocusRequest | null>(null);

export const stepKey = (id: string): string => `step:${id}`;
export const triggerKey = (id: string): string => `trigger:${id}`;

/** The card an issue belongs to; `null` for one about the whole automation. */
export function issueKey({ stepId, triggerId }: ValidationIssue): string | null {
  if (stepId) return stepKey(stepId);
  return triggerId ? triggerKey(triggerId) : null;
}

/** Spread on a card's root, so a nested card's fields are not taken for its own. */
export const ISSUE_CARD = { 'data-issue-card': '', tabIndex: -1 } as const;

/** Marks a control that has to be used because something is missing. A field needs only `aria-required`. */
export const gap = (missing: boolean) => ({ 'data-gap': missing ? '' : undefined });

function isEmpty(control: HTMLElement): boolean {
  if (control.dataset.gap !== undefined) return true;
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) return control.value.trim() === '';
  return control.dataset.placeholder !== undefined;
}

function focusFirstGap(card: HTMLElement): void {
  const own = (selector: string) =>
    [...card.querySelectorAll<HTMLElement>(selector)].filter((el) => el.closest('[data-issue-card]') === card);
  const target = own('[data-gap], [aria-required="true"]').find(isEmpty) ?? own('input, textarea')[0] ?? card;
  target.focus();
  target.scrollIntoView?.({ block: 'center' });
}

export function useIssueFocus(key: string, open = true, reveal?: () => void): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const request = useContext(IssueFocusContext);
  const handled = useRef(request);
  useEffect(() => {
    if (request?.key !== key || handled.current === request) return;
    if (!open) {
      reveal?.();
      return;
    }
    handled.current = request;
    if (ref.current) focusFirstGap(ref.current);
  }, [request, open]);
  return ref;
}
