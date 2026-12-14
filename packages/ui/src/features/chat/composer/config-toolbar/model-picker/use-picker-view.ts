'use client';

/**
 * What the picker shows: the tile browsed, the query, the lit row and the level swept on its
 * bars. The list keeps the height it opened with, so tiles and search never move the strip.
 * A side chat has no strip, so its list holds every model of its provider, endpoints included.
 */
import { useMemo, useState } from 'react';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { useModelFavourites } from '@/store/model-favourites';
import { useSettingsStore } from '@/store/settings';
import { activeModel } from '../active-model';
import { rowEffort, startingEffort, UNKNOWN_EFFORT, type RowEffort } from './picker-effort';
import {
  favouriteRows,
  pickerSources,
  rowKey,
  searchRows,
  sourceSections,
  type PickerRow,
  type PickerSection,
  type PickerSource,
} from './picker-catalog';
import type { ModelPickerProps } from './picker-props';

export const FAVOURITES = 'favourites';
export const OLDER_FOLD = 'fold:older';
const ROWS_MIN = 3;
const ROWS_MAX = 10;

/** Focusable list stops, top to bottom: the Older models fold, then rows when open. */
export function listStops(sections: PickerSection[], olderOpen: boolean): string[] {
  return sections.flatMap((section) => [
    ...(section.label ? [OLDER_FOLD] : []),
    ...(section.id !== 'older' || olderOpen ? section.rows.map((row) => row.key) : []),
  ]);
}

/** The tile's source; a side chat's one list merges its provider's sources. */
function shownSource(sources: PickerSource[], shownId: string, activeId: string, ownOnly: boolean): PickerSource {
  const own = sources.find((source) => source.id === (ownOnly ? activeId : shownId));
  const empty = { id: '', adapterId: activeId, name: '', installed: true, models: [] };
  return ownOnly && own ? { ...own, models: sources.flatMap((source) => source.models) } : (own ?? empty);
}

function usePickerCatalog(props: ModelPickerProps) {
  const { activeId, active, currentModelId, modelLabel, reportDetail } = activeModel(props);
  const favourites = useModelFavourites((s) => s.keys);
  const providers = useSettingsStore((s) => s.providers);
  const ownOnly = props.hideProviderSwitch ?? false;
  const sources = useMemo(() => {
    const all = pickerSources(props.adapters, active, currentModelId);
    return ownOnly ? all.filter((source) => source.adapterId === activeId) : all;
  }, [props.adapters, active, currentModelId, ownOnly, activeId]);
  const home = sources.find(
    (source) => source.adapterId === activeId && source.models.some((m) => m.id === currentModelId),
  );
  const searchable =
    props.locked && props.switchBlockedReason ? sources.filter((s) => s.adapterId === activeId) : sources;
  /** What picking a row by its name gives. Another provider's row starts on that provider's own
   *  effort: known for a draft, set by its saved snapshot or defaults once a chat runs. */
  const effortOf = (row: PickerRow): RowEffort => {
    if (row.adapterId === activeId) return rowEffort(props.chat, row.model, props.providerDefaults);
    return props.draftMode ? startingEffort(row.adapterId, row.model, providers[row.adapterId]) : UNKNOWN_EFFORT;
  };
  const selectedKey = rowKey(activeId, currentModelId);
  const shown = { activeId, currentModelId, modelLabel, reportDetail, sources, selectedKey, effortOf, favourites };
  return { shown, home, ownOnly, searchable };
}

export function usePickerView(props: ModelPickerProps) {
  const { shown, home, ownOnly, searchable } = usePickerCatalog(props);
  const { activeId, currentModelId, sources, selectedKey, favourites } = shown;
  const [browse, setBrowse] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [hi, setHi] = useState<string | null>(null);
  const [sweep, setSweep] = useState<EffortLevel | null>(null);
  const [olderOpen, setOlderOpen] = useState(
    () => home?.models.some((m) => m.id === currentModelId && m.isOlder) ?? false,
  );

  const shownId = ownOnly ? activeId : (browse ?? home?.id ?? activeId);
  const sections: PickerSection[] = query.trim()
    ? [{ id: 'hits', rows: searchRows(searchable, query) }]
    : shownId === FAVOURITES
      ? [{ id: 'favourites', rows: favouriteRows(sources, favourites) }]
      : sourceSections(shownSource(sources, shownId, activeId, ownOnly));
  const stops = listStops(sections, olderOpen);
  /** The list's way in: the lit stop, else the selected one, else the first, whichever is listed. */
  const anchor = [hi, selectedKey].find((key) => key != null && stops.includes(key)) ?? stops[0] ?? null;
  const [rows] = useState(() => Math.min(Math.max(stops.length, ROWS_MIN), ROWS_MAX));
  /** A query lights its first hit, so Enter picks it. */
  const search = (next: string) => {
    setQuery(next);
    setSweep(null);
    setHi(next.trim() ? (searchRows(searchable, next)[0]?.key ?? null) : null);
  };
  const rowOf = (key: string | null): PickerRow | undefined =>
    key ? sections.flatMap((section) => section.rows).find((row) => row.key === key) : undefined;

  const listing = { sections, stops, anchor, rows, rowOf };
  return {
    ...shown,
    shownId,
    browse,
    setBrowse,
    query,
    search,
    hi,
    setHi,
    sweep,
    setSweep,
    olderOpen,
    setOlderOpen,
    ...listing,
  };
}

export type PickerView = ReturnType<typeof usePickerView>;
