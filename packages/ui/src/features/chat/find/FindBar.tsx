import React, { useEffect, useRef, useCallback } from 'react';
import { X, ChevronUp, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { findPosition, useFindInChatStore } from './find-in-chat-store';
import { useLegacyFind } from './legacy-find';
import { focusVisibleComposer } from '../composer/focus-composer';

/** Focuses the field when find opens; closing find gives the keyboard back to what had it, else to the composer. */
function useFindFocus() {
  const isOpen = useFindInChatStore((s) => s.isOpen);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    inputRef.current?.focus();
    return () => {
      cameFrom.current = null;
    };
  }, [isOpen]);
  const onFocus = useCallback((event: React.FocusEvent<HTMLInputElement>) => {
    const left = event.relatedTarget;
    if (left instanceof HTMLElement && !event.currentTarget.parentElement?.contains(left)) cameFrom.current = left;
  }, []);
  const close = useCallback(() => {
    const target = cameFrom.current;
    useFindInChatStore.getState().close();
    target?.focus({ preventScroll: true });
    if (!target || document.activeElement !== target) focusVisibleComposer();
  }, []);
  return { inputRef, onFocus, close };
}

function useFindKeyboard(close: () => void) {
  const { next, prev } = useFindInChatStore();
  return useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!['Enter', 'Escape', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Escape') close();
      else if (event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey)) prev();
      else next();
    },
    [next, prev, close],
  );
}

function FindNavigation({ count, close }: { count: number; close: () => void }) {
  const { prev, next } = useFindInChatStore();
  const buttons = [
    { id: 'prev', label: 'Previous match', action: prev, Icon: ChevronUp },
    { id: 'next', label: 'Next match', action: next, Icon: ChevronDown },
    { id: 'close', label: 'Close find bar', action: close, Icon: X },
  ];
  return buttons.map(({ id, label, action, Icon }) => (
    <button
      key={id}
      data-testid={`thread-find-${id}`}
      type="button"
      onClick={action}
      disabled={id !== 'close' && count === 0}
      aria-label={label}
      className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent disabled:opacity-30"
    >
      <Icon size={14} />
    </button>
  ));
}

export function FindBar(): React.ReactElement | null {
  const { isOpen, serverTotal, loading, error, truncated, query, matches, activeIndex, setQuery } =
    useFindInChatStore();
  const { current, total: count } = findPosition({ serverTotal, matches, activeIndex });
  const { inputRef, onFocus, close } = useFindFocus();
  const handleKeyDown = useFindKeyboard(close);
  useLegacyFind();
  if (!isOpen) return null;
  return (
    <div
      data-testid="find-bar"
      className="flex items-center gap-2 border-b border-border bg-card px-[12px] py-[6px] text-xs"
    >
      <input
        ref={inputRef}
        data-testid="thread-find-input"
        type="text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onFocus={onFocus}
        onKeyDown={handleKeyDown}
        placeholder="Find in chat…"
        aria-label="Find in chat"
        className={cn(
          'min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-sm text-foreground',
          'placeholder:text-muted-foreground focus:focus-line-inset',
        )}
      />
      <span className="min-w-[3rem] shrink-0 text-center text-muted-foreground">
        {query ? `${current}/${count}` : ''}
      </span>
      {loading && <span role="status">Searching...</span>}
      {truncated && <span data-testid="thread-find-limit">Stepping through the newest 2,000 matches</span>}
      {error && <span role="alert">{error}</span>}
      <FindNavigation count={count} close={close} />
    </div>
  );
}
