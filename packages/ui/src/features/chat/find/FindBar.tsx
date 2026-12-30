import { FieldMessage } from '@/components/ui/field-feedback';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { FindResults } from './FindResults';
import React, { useContext, useEffect, useRef, useCallback } from 'react';
import { X, ChevronUp, ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { findPosition, FindContext } from './find-in-chat-store';
import { useLegacyFind } from './legacy-find';
import { focusVisibleComposer } from '../composer/focus-composer';

/** Focuses the field when find opens; closing find gives the keyboard back to what had it, else to the composer. */
function useFindFocus() {
  const useFind = useContext(FindContext);
  const isOpen = useFind((s) => s.isOpen);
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
    useFind.getState().close();
    target?.focus({ preventScroll: true });
    if (!target || document.activeElement !== target) focusVisibleComposer();
  }, [useFind]);
  return { inputRef, onFocus, close };
}

function useFindKeyboard(close: () => void, choose: () => void, listing: boolean) {
  const useFind = useContext(FindContext);
  const { next, prev } = useFind();
  return useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (!['Enter', 'Escape', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Escape') close();
      else if (event.key === 'Enter' && listing && !event.shiftKey) choose();
      else if (event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey)) prev();
      else next();
    },
    [next, prev, close, choose, listing],
  );
}

function FindNavigation({ count, close }: { count: number; close: () => void }) {
  const useFind = useContext(FindContext);
  const { prev, next } = useFind();
  const buttons = [
    { id: 'prev', label: 'Previous match', action: prev, Icon: ChevronUp },
    { id: 'next', label: 'Next match', action: next, Icon: ChevronDown },
    { id: 'close', label: 'Close find bar', action: close, Icon: X },
  ];
  return buttons.map(({ id, label, action, Icon }) => (
    <Hint key={id} label={label}>
      <Button
        data-testid={`thread-find-${id}`}
        variant="ghost"
        size="icon-xs"
        onClick={action}
        disabledReason={id !== 'close' && count === 0 ? 'There are no matches to move between.' : undefined}
        aria-label={label}
        className="text-muted-foreground"
      >
        <Icon />
      </Button>
    </Hint>
  ));
}

export function FindBar(): React.ReactElement | null {
  const useFind = useContext(FindContext);
  const { isOpen, serverTotal, loading, error, truncated, query, matches, activeIndex, setQuery } = useFind();
  const { current, total: count } = findPosition({ serverTotal, matches, activeIndex });
  const { inputRef, onFocus, close } = useFindFocus();
  const [list, setList] = React.useState(false);
  const [root, setRoot] = React.useState<Element | null>(null);
  const choose = (index = activeIndex) => {
    setList(false);
    useFind.setState((s) => ({ activeIndex: index, unseen: false, navigation: s.navigation + 1 }));
    inputRef.current?.focus();
  };
  const handleKeyDown = useFindKeyboard(close, () => choose(), list && !!matches.length);
  useLegacyFind();
  if (!isOpen) return null;
  return (
    <div
      data-testid="find-bar"
      className="relative flex items-center gap-2 border-b border-border bg-card px-[12px] py-[6px] text-meta"
    >
      <div className="relative flex min-w-0 flex-1 items-center rounded border border-border bg-background has-[input:focus-visible]:focus-line-inset">
        <Search aria-hidden className="ml-2 size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          data-testid="thread-find-input"
          type="text"
          value={query}
          onChange={(event) => {
            setList(true);
            setRoot(event.target.closest('[data-testid="chat-thread"]'));
            setQuery(event.target.value);
          }}
          onFocus={onFocus}
          onKeyDown={handleKeyDown}
          placeholder="Find in chat…"
          aria-label="Find in chat"
          className={cn(
            'min-w-0 flex-1 bg-transparent px-2 outline-none py-1 text-sm text-foreground',
            'placeholder:text-muted-foreground',
          )}
        />
        <FadeLabel className="pr-2 text-center text-muted-foreground">
          {query ? (count ? `${current} of ${count}` : 'No results in messages') : ''}
        </FadeLabel>
      </div>
      {loading && <span role="status">Searching…</span>}
      {truncated && <span data-testid="thread-find-limit">Stepping through the newest 2,000 matches</span>}
      <FieldMessage error={error ?? undefined} />
      {list && query && !!matches.length && <FindResults root={root} onChoose={choose} />}
      <FindNavigation count={count} close={close} />
    </div>
  );
}
