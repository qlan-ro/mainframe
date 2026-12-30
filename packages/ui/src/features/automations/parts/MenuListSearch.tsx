/** MenuListSearch — the search over a dropdown menu's rows. The caller filters; the arrow and Enter go to the first row left. */
import type { KeyboardEvent } from 'react';
import { StateRow } from '@/features/shared/StateRow';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';

export const SEARCH_ABOVE = 8;

export const matchesQuery = (query: string, ...names: string[]) =>
  names.some((name) => name.toLowerCase().includes(query.trim().toLowerCase()));

interface MenuListSearchProps {
  query: string;
  onQuery: (query: string) => void;
  label: string;
  empty: boolean;
  testId: string;
}

/** Keeps typed letters from the menu, which would jump to a row starting with them. */
function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key === 'Escape' || event.key === 'Tab') return;
  event.stopPropagation();
  if (event.nativeEvent.isComposing || (event.key !== 'ArrowDown' && event.key !== 'Enter')) return;
  event.preventDefault();
  const first = event.currentTarget.closest('[role=menu]')?.querySelector<HTMLElement>('[role=menuitem]');
  if (event.key === 'ArrowDown') first?.focus();
  else first?.click();
}

export function MenuListSearch({ query, onQuery, label, empty, testId }: MenuListSearchProps) {
  return (
    <>
      <MenuSearchField className="mb-1">
        <MenuSearchInput
          autoFocus
          data-testid={testId}
          aria-label={label}
          placeholder={`${label}…`}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </MenuSearchField>
      {empty && (
        <div className="px-2">
          <StateRow state="empty" message={`Nothing matches “${query.trim()}”`} />
        </div>
      )}
    </>
  );
}
