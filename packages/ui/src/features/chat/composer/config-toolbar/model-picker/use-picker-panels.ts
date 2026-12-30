import { useState } from 'react';
import { useModelFavourites } from '@/store/model-favourites';
import type { PickerRow } from './picker-catalog';
import { FAVOURITES, type PickerView } from './use-picker-view';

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
