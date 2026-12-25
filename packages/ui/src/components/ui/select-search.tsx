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
  const target = event.key === 'ArrowUp' ? items[items.length - 1] : items[0];
  target?.focus();
  // Radix ignores clicks after mouse movement, so use its keyboard selection path.
  if (event.key === 'Enter') target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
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
  React.useEffect(() => {
    if (!searchable) return;
    const frame = requestAnimationFrame(() => search.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [searchable]);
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
        onKeyDown={(event) => returnToSearch(event, search.current)}
        ref={ref}
        className="min-h-0 w-full not-focus-within:[&_[data-first-match]]:bg-sidebar-accent"
      >
        {children}
      </SelectPrimitive.Viewport>
    </>
  );
}
