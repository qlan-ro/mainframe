'use client';

/**
 * Two of the picker's focus paths. Unstarring a row in Favourites takes it out of the list, so its
 * neighbour takes the light and the focus. The footer's permissions open on their slider and hand
 * the focus back to the chip on Escape.
 */
import { useEffect, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useModelFavourites } from '@/store/model-favourites';
import type { PickerRow } from './picker-catalog';
import { FAVOURITES, type PickerView } from './use-picker-view';

const CHIP = '[data-testid=composer-model-permissions-chip]';

export function useFavouriteToggle(
  view: PickerView,
  light: (key: string | null, focus?: boolean) => void,
  focusSearch: () => void,
) {
  const toggle = useModelFavourites((s) => s.toggle);
  const [said, say] = useState('');
  const toggleFavourite = (row: PickerRow) => {
    const removing = view.favourites.includes(row.key);
    say(`${row.model.label} ${removing ? 'removed from' : 'added to'} Favourites`);
    if (removing && view.shownId === FAVOURITES && !view.query.trim()) {
      const at = view.stops.indexOf(row.key);
      const next = view.stops[at + 1] ?? view.stops[at - 1] ?? null;
      const focused = document.activeElement?.closest('[role=listbox]') != null;
      if (next) light(next, focused);
      else if (focused) focusSearch();
    }
    toggle(row.key);
  };
  return { said, toggleFavourite };
}

export function usePermissionsPanel(root: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>('[data-picker-sub] [role=slider]')?.focus();
  }, [open, root]);

  const closeOutside = (event: PointerEvent) => {
    if (open && !(event.target as HTMLElement).closest(`[data-picker-sub],${CHIP}`)) setOpen(false);
  };
  /** True when Escape closed the panel. */
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return false;
    setOpen(false);
    root.current?.querySelector<HTMLElement>(CHIP)?.focus();
    event.stopPropagation();
    return true;
  };
  return { open, toggle: () => setOpen(!open), closeOutside, escape };
}
