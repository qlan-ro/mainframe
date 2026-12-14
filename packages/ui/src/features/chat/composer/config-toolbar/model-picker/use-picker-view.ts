'use client';

/**
 * What the picker shows: the tile browsed, the query, the lit row and the level swept on its
 * bars. The list keeps the height it opened with, so tiles and search never move the strip.
 */
import { useMemo, useState } from 'react';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { useModelFavourites } from '@/store/model-favourites';
import { activeModel } from '../active-model';
import {
  favouriteRows,
  pickerSources,
  rowKey,
  searchRows,
  sourceSections,
  type PickerRow,
  type PickerSection,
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

export function usePickerView(props: ModelPickerProps) {
  const { activeId, active, currentModelId, modelLabel, reportDetail } = activeModel(props);
  const favourites = useModelFavourites((s) => s.keys);
  const ownOnly = props.hideProviderSwitch ?? false;
  const sources = useMemo(() => {
    const all = pickerSources(props.adapters, active, currentModelId);
    return ownOnly ? all.filter((source) => source.adapterId === activeId) : all;
  }, [props.adapters, active, currentModelId, ownOnly, activeId]);
  const selectedKey = rowKey(activeId, currentModelId);
  const home = sources.find(
    (source) => source.adapterId === activeId && source.models.some((m) => m.id === currentModelId),
  );
  const homeId = home?.id ?? activeId;
  const [browse, setBrowse] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [hi, setHi] = useState<string | null>(null);
  const [sweep, setSweep] = useState<EffortLevel | null>(null);
  const [olderOpen, setOlderOpen] = useState(
    () => home?.models.some((m) => m.id === currentModelId && m.isOlder) ?? false,
  );

  const shownId = browse ?? homeId;
  const searchable =
    props.locked && props.switchBlockedReason ? sources.filter((s) => s.adapterId === activeId) : sources;
  const sections: PickerSection[] = query.trim()
    ? [{ id: 'hits', rows: searchRows(searchable, query) }]
    : shownId === FAVOURITES
      ? [{ id: 'favourites', rows: favouriteRows(sources, favourites) }]
      : sourceSections(
          sources.find((source) => source.id === shownId) ?? {
            id: '',
            adapterId: activeId,
            name: '',
            installed: true,
            models: [],
          },
        );
  const stops = listStops(sections, olderOpen);
  const [rows] = useState(() => Math.min(Math.max(stops.length, ROWS_MIN), ROWS_MAX));
  /** A query lights its first hit, so Enter picks it. */
  const search = (next: string) => {
    setQuery(next);
    setSweep(null);
    setHi(next.trim() ? (searchRows(searchable, next)[0]?.key ?? null) : null);
  };
  const rowOf = (key: string | null): PickerRow | undefined =>
    key ? sections.flatMap((section) => section.rows).find((row) => row.key === key) : undefined;

  return {
    activeId,
    currentModelId,
    modelLabel,
    reportDetail,
    sources,
    selectedKey,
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
    sections,
    stops,
    rows,
    rowOf,
    favourites,
  };
}

export type PickerView = ReturnType<typeof usePickerView>;
