/**
 * Every path through the picker without a pointer: ↑↓ through the list (↑ from the top goes back to
 * the search), ←→ change the lit row's level, Enter picks, ⌘D stars, and typing searches.
 * Escape takes back a swept level before it closes anything.
 */
import type { KeyboardEvent } from 'react';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { effortLevels } from './picker-effort';
import type { PickerRow } from './picker-catalog';
import { OLDER_FOLD, type PickerView } from './use-picker-view';

export const FAVOURITE_CHORD = isMacPlatform() ? '⌘D' : 'Ctrl+D';

export interface PickerKeyDeps {
  view: PickerView;
  pending: boolean;
  pick: (row: PickerRow, level?: EffortLevel | null) => void;
  light: (key: string | null, focus?: boolean) => void;
  focusSearch: () => void;
  toggleFavourite: (row: PickerRow) => void;
}

const MOVES: Record<string, (here: number, last: number) => number> = {
  ArrowDown: (here, last) => Math.min(here + 1, last),
  ArrowUp: (here) => Math.max(here - 1, 0),
  Home: () => 0,
  End: (_, last) => last,
};

/** ←→ on a lit row: the next level along its own scale. From an unknown level the first press
 *  lands on the model's default, else on the end it moves from. */
function stepLevel({ view }: PickerKeyDeps, row: PickerRow, side: number) {
  const levels = effortLevels(row.model);
  const given = view.effortOf(row);
  if (given.locked || levels.length < 2) return;
  const from = (view.hi === row.key ? view.sweep : null) ?? given.level;
  const landing = row.model.defaultEffort && levels.includes(row.model.defaultEffort) ? row.model.defaultEffort : null;
  const at = from ? levels.indexOf(from) + side : landing ? levels.indexOf(landing) : side > 0 ? 0 : levels.length - 1;
  view.setHi(row.key);
  view.setSweep(levels[Math.min(Math.max(at, 0), levels.length - 1)]!);
}

function listKey(event: KeyboardEvent, deps: PickerKeyDeps): boolean {
  const { view } = deps;
  // While a pick is out the focus stays on it.
  if (deps.pending) return event.key !== 'Escape' && event.key !== 'Tab';
  const focused = (event.target as HTMLElement).closest('[data-row-key]')?.getAttribute('data-row-key');
  const current = focused ?? view.hi ?? view.selectedKey;
  const here = Math.max(view.stops.indexOf(current), 0);
  if (event.key === 'ArrowUp' && here === 0) return (deps.focusSearch(), true);
  const move = MOVES[event.key];
  if (move && view.stops.length) return (deps.light(view.stops[move(here, view.stops.length - 1)]!, true), true);
  const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  const enter = event.key === 'Enter' || event.key === ' ';
  if (current === OLDER_FOLD && (side || enter)) return (view.setOlderOpen(side ? side > 0 : !view.olderOpen), true);
  const row = view.rowOf(current);
  if (!row) return false;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') return (deps.toggleFavourite(row), true);
  if (side) return (stepLevel(deps, row, side), true);
  if (enter) return (deps.pick(row, view.hi === row.key ? view.sweep : null), true);
  if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) deps.focusSearch();
  return false;
}

function searchKey(event: KeyboardEvent, { view, light, pick }: PickerKeyDeps): boolean {
  const first = view.stops[0];
  if (event.key === 'ArrowDown' && first) return (light(view.query.trim() ? first : view.anchor, true), true);
  const row = view.rowOf(view.hi) ?? view.rowOf(first ?? null);
  if (event.key === 'Enter' && view.query.trim() && row) return (pick(row, view.sweep), true);
  return false;
}

export function pickerKeyDown(event: KeyboardEvent, deps: PickerKeyDeps) {
  const target = event.target as HTMLElement;
  let done = false;
  if (event.key === 'Escape' && deps.view.sweep) {
    deps.view.setSweep(null);
    done = true;
  } else if (target.closest('[role=listbox]')) done = listKey(event, deps);
  else if (target.matches('[data-picker-search]')) done = searchKey(event, deps);
  if (!done) return;
  event.preventDefault();
  event.stopPropagation();
}
