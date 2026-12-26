import { Select as SelectPrimitive } from 'radix-ui';
import * as React from 'react';
import { MenuSearchField, MenuSearchInput } from './menu-search';

function matches(viewport: HTMLElement) {
  return Array.from(viewport.querySelectorAll<HTMLElement>('[role=option]:not([hidden]):not([aria-disabled=true])'));
}

function searchKeys(event: React.KeyboardEvent<HTMLInputElement>, viewport: HTMLElement) {
  if (event.key === 'Escape' || event.key === 'Tab') return;
  event.stopPropagation();
  if (event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  const items = matches(viewport);
  if (event.key === 'Enter') {
    const typed = event.currentTarget.value.trim();
    choose(typed ? items[0] : items.find((item) => item.dataset.state === 'checked'));
  } else items[event.key === 'ArrowUp' ? items.length - 1 : 0]?.focus();
}

/** Radix ignores clicks after mouse movement, so this takes its keyboard path. */
function choose(item: HTMLElement | undefined) {
  item?.focus();
  item?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

/** The query after a key typed on a row, which the pointer focuses in passing. Undefined when the key is not text. */
function typedOnRow(event: React.KeyboardEvent, query: string) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
  if (event.key === 'Backspace') return query.slice(0, -1);
  // Space picks a row until a name is being typed.
  if (event.key.length === 1 && (event.key !== ' ' || query)) return query + event.key;
}

function returnToSearch(event: React.KeyboardEvent<HTMLDivElement>, search: HTMLInputElement | null) {
  if (search && event.key === 'ArrowUp' && matches(event.currentTarget)[0] === event.target) {
    event.preventDefault();
    search.focus();
  }
}

function filterOptions(viewport: HTMLElement, query: string) {
  const options = viewport.querySelectorAll<HTMLElement>('[role=option]');
  const searchable = options.length > 8;
  const term = searchable ? query.toLowerCase().trim() : '';
  // Keep the selected item mounted so Radix can still show its label in the trigger.
  for (const option of options) {
    option.hidden = !!term && !option.textContent?.toLowerCase().includes(term);
  }
  viewport.querySelector('[data-first-match]')?.removeAttribute('data-first-match');
  if (term) matches(viewport)[0]?.setAttribute('data-first-match', '');
  return { searchable, empty: !viewport.querySelector('[role=option]:not([hidden])') };
}

function useSearchFocus(
  viewport: React.RefObject<HTMLElement | null>,
  search: React.RefObject<HTMLInputElement | null>,
  searchable: boolean,
) {
  React.useEffect(() => {
    if (!searchable) return;
    const focusSearch = () => search.current?.focus();
    const frame = requestAnimationFrame(focusSearch);
    // Radix focuses the list itself when the pointer leaves a row.
    const list = viewport.current?.closest('[role=listbox]');
    list?.addEventListener('focus', focusSearch);
    return () => {
      cancelAnimationFrame(frame);
      list?.removeEventListener('focus', focusSearch);
    };
  }, [viewport, search, searchable]);
}

export function SelectOptions({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [query, setQuery] = React.useState('');
  const [searchable, setSearchable] = React.useState(false);
  const [empty, setEmpty] = React.useState(false);
  const search = React.useRef<HTMLInputElement>(null);
  React.useLayoutEffect(() => {
    const viewport = ref.current!;
    const result = filterOptions(viewport, query);
    setSearchable(result.searchable);
    setEmpty(result.empty);
  }, [children, query]);
  useSearchFocus(ref, search, searchable);
  function typeInSearch(event: React.KeyboardEvent) {
    const next = searchable ? typedOnRow(event, query) : undefined;
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    search.current?.focus();
    setQuery(next);
  }
  return (
    <>
      {searchable && (
        <MenuSearchField className="mb-1">
          <MenuSearchInput
            type="search"
            ref={search}
            aria-label="Search options"
            placeholder="Search…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => searchKeys(event, ref.current!)}
          />
        </MenuSearchField>
      )}
      {searchable && empty && (
        <span role="status" className="px-2 py-1 text-control text-muted-foreground">
          No matches
        </span>
      )}
      <SelectPrimitive.Viewport
        onKeyDownCapture={typeInSearch}
        onKeyDown={(event) => returnToSearch(event, search.current)}
        ref={ref}
        className="min-h-0 w-full not-focus-within:[&_[data-first-match]]:bg-sidebar-accent"
      >
        {children}
      </SelectPrimitive.Viewport>
    </>
  );
}
