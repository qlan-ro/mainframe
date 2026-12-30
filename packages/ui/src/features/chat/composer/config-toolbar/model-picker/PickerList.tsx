'use client';

/**
 * The model list: a listbox as tall as the rows it opened with, scrolling inside, and shorter
 * when the window leaves the picker less room. The Older models fold sits below the current
 * ones; a search lists hits from every provider.
 */
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PickerRow } from './PickerRow';
import { sourceOf, type PickerRow as Row } from './picker-catalog';
import { FAVOURITE_CHORD } from './picker-keys';
import type { ModelPickerProps } from './picker-props';
import { OLDER_FOLD, type PickerView } from './use-picker-view';

const ROW = 32;

export interface PickerListProps {
  props: ModelPickerProps;
  view: PickerView;
  pending: string | null;
  /** The running model's row, while a change to another waits for its answer. */
  inUse: string | null;
  pick: (row: Row, level?: Parameters<ModelPickerProps['setEffort']>[0]) => void;
  /** Lights a stop and gives it the focus when the list holds it. */
  light: (key: string | null, focus?: boolean) => void;
  toggleFavourite: (row: Row) => void;
  listLabel: string;
}

export function PickerList({ listLabel, ...rest }: PickerListProps) {
  const { view, pending } = rest;
  return (
    <div
      role="listbox"
      aria-label={listLabel}
      aria-busy={pending != null || undefined}
      data-testid="composer-model-list"
      data-scrollbar="none"
      style={{ height: view.rows * ROW }}
      onPointerLeave={() => view.setSweep(null)}
      className="mx-1 mb-[11px] min-h-16 shrink overflow-auto overscroll-contain"
    >
      {view.stops.length > 0 || view.sections.some((section) => section.rows.length > 0) ? (
        <ListSections {...rest} />
      ) : (
        <p
          role="status"
          data-testid="composer-model-none"
          className="px-2.5 py-[18px] text-center text-control text-picker-sub"
        >
          {emptyNote(view)}
        </p>
      )}
    </div>
  );
}

function emptyNote(view: PickerView) {
  if (view.query.trim()) return `No model matches “${view.query.trim()}”.`;
  if (view.shownId === 'favourites')
    return `No favourites yet. Hover a model and click its star, or press ${FAVOURITE_CHORD}.`;
  return 'No models.';
}

function ListSections({
  props,
  view,
  pending,
  inUse,
  pick,
  light,
  toggleFavourite,
}: Omit<PickerListProps, 'listLabel'>) {
  const blocked = props.locked ? (props.switchBlockedReason ?? null) : null;
  const hover = (key: string) => {
    if (pending || key === view.hi) return;
    light(key, document.activeElement?.closest('[role=listbox]') != null);
  };
  const icons = view.query.trim() !== '' || view.shownId === 'favourites';
  return view.sections.map((section) => (
    <div key={section.id} role="group" aria-label={section.label}>
      {section.label && (
        <OlderFold label={section.label} count={section.rows.length} view={view} onHover={() => hover(OLDER_FOLD)} />
      )}
      {(section.id !== 'older' || view.olderOpen) &&
        section.rows.map((row) => {
          const other = row.adapterId !== view.activeId;
          return (
            <div key={row.key} onPointerMove={() => hover(row.key)}>
              <PickerRow
                row={row}
                mark={icons ? { adapterId: row.adapterId, group: sourceOf(view.sources, row)?.group } : undefined}
                selected={row.key === view.selectedKey}
                inUse={row.key === inUse}
                lit={view.hi === row.key}
                tabbable={view.anchor === row.key}
                pending={pending === row.key}
                inactive={pending != null || (other && blocked != null)}
                effort={view.effortOf(row)}
                sweep={view.hi === row.key ? view.sweep : null}
                favourite={view.favourites.includes(row.key)}
                onPick={(level) => pick(row, level)}
                onSweep={view.setSweep}
                onFavourite={() => toggleFavourite(row)}
              />
            </div>
          );
        })}
    </div>
  ));
}

interface OlderFoldProps {
  label: string;
  count: number;
  view: PickerView;
  onHover: () => void;
}

function OlderFold({ label, count, view, onHover }: OlderFoldProps) {
  return (
    <div
      role="button"
      tabIndex={view.anchor === OLDER_FOLD ? 0 : -1}
      aria-expanded={view.olderOpen}
      data-row-key={OLDER_FOLD}
      data-testid="composer-model-older-header"
      onPointerMove={onHover}
      onClick={() => view.setOlderOpen(!view.olderOpen)}
      className={cn(
        'flex h-8 cursor-default items-center rounded-[7px] pr-2.5 pl-[15px] text-control font-medium text-picker-sub select-none focus-visible:focus-line-inset',
        view.hi === OLDER_FOLD && 'bg-picker-lit',
      )}
    >
      <span className="mr-[7.5px] flex w-4 justify-center">
        <ChevronRight
          aria-hidden
          className={cn(
            'size-[13px] transition-transform duration-100 motion-reduce:transition-none',
            view.olderOpen && 'rotate-90',
          )}
        />
      </span>
      {label}
      <span className="ml-auto font-normal tabular-nums">{count}</span>
    </div>
  );
}
