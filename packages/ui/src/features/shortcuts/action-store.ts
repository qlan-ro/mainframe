/**
 * Shortcut id → handler. The registry holds pure data (D4); the behavior is
 * registered here by whichever scope owns it, so a chord whose owner is not
 * mounted stays inert — that is what keeps the chat-scoped chords (find,
 * splits, focus-composer, surface toggles) working exactly as they do today.
 *
 * Each registration removes itself on unmount. An accepting scoped handler
 * takes precedence over the newest unscoped handler.
 */
import { useEffect, useRef } from 'react';
import type { ShortcutAction } from './shortcut-types';
import type { ShortcutId } from './registry';

type ActionRef = { current: ShortcutAction; accepts?: () => boolean };

const registrations = new Map<string, ActionRef[]>();

/** The handler the dispatcher should call, or null when the id is unbound. */
export function shortcutAction(id: string): ShortcutAction | null {
  const stack = registrations.get(id);
  if (stack == null || stack.length === 0) return null;
  let fallback: ShortcutAction | null = null;
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i]!;
    if (entry.accepts?.()) return entry.current;
    if (!entry.accepts) fallback ??= entry.current;
  }
  return fallback;
}

/**
 * `id` is a `ShortcutId`, so a typo or a renamed registry entry is a compile
 * error rather than a permanently dead chord. The callback lives in a ref, so
 * a re-render swaps the behavior without re-registering.
 */
export function useShortcutAction(id: ShortcutId, fn: ShortcutAction, accepts?: () => boolean): void {
  const ref = useRef(fn);
  ref.current = fn;

  useEffect(() => {
    const stack = registrations.get(id) ?? [];
    const entry = {
      get current() {
        return ref.current;
      },
      accepts,
    };
    stack.push(entry);
    registrations.set(id, stack);
    return () => {
      const current = registrations.get(id);
      if (current == null) return;
      const at = current.lastIndexOf(entry);
      if (at !== -1) current.splice(at, 1);
      if (current.length === 0) registrations.delete(id);
    };
  }, [id, accepts]);
}
