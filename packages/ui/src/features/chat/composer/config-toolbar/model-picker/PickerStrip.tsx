'use client';

/**
 * The strip under the search: Favourites, one tile per provider and per endpoint group, and +
 * to add a provider in Settings. The tile shown sits on a blue tile. Before the first message a
 * provider tile picks that provider; after it, a tile only browses. A blocked switch turns the
 * other providers off and says why.
 */
import { Plus } from 'lucide-react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Hint } from '@/components/ui/hint';
import { providerMarkColor } from '@/features/shared/provider-avatar';
import { cn } from '@/lib/utils';
import { PickerMark } from './PickerMark';
import type { PickerSource } from './picker-catalog';
import { FAVOURITES } from './use-picker-view';

interface PickerStripProps {
  sources: PickerSource[];
  shownId: string;
  activeId: string;
  pending: boolean;
  blockedReason: string | null;
  onShow: (source: PickerSource | typeof FAVOURITES) => void;
  onAdd: () => void;
  /** ↓ from the strip goes to the list. */
  onDown: () => void;
}

const TILE =
  'flex h-[31px] w-[33px] shrink-0 items-center justify-center rounded-[8px] text-picker-mark focus-visible:focus-line disabled:cursor-default';

/** ←→ move between the tiles that can be picked; ↓ goes to the list. */
function stripKeys(event: KeyboardEvent<HTMLDivElement>, onDown: () => void) {
  const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (event.key === 'ArrowDown') onDown();
  else if (side) {
    const tiles = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]:not(:disabled)')];
    const at = tiles.indexOf(document.activeElement as HTMLButtonElement);
    tiles[(at + side + tiles.length) % tiles.length]?.focus();
  } else return;
  event.preventDefault();
}

function tileTestId(source: PickerSource) {
  return source.group
    ? `composer-model-group-${source.id.split('/')[1]}`
    : `composer-adapter-select-option-${source.id}`;
}

export function PickerStrip({
  sources,
  shownId,
  activeId,
  pending,
  blockedReason,
  onShow,
  onAdd,
  onDown,
}: PickerStripProps) {
  const tile = (id: string, label: string, body: ReactNode, onClick: () => void, off: boolean, testId: string) => {
    const on = id === shownId;
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={on}
        aria-label={label}
        title={label}
        tabIndex={on ? 0 : -1}
        disabled={off}
        data-testid={testId}
        onClick={onClick}
        className={cn(
          TILE,
          on
            ? 'bg-picker-tile text-picker-tile-ink'
            : 'hover:bg-picker-lit disabled:opacity-35 disabled:hover:bg-transparent',
          !on && id === FAVOURITES && 'text-picker-ink disabled:opacity-100',
        )}
      >
        {body}
      </button>
    );
  };
  const sourceTile = (source: PickerSource) => {
    const blocked = blockedReason != null && source.adapterId !== activeId;
    const colour = source.id !== shownId && !source.group ? providerMarkColor(source.adapterId) : null;
    const button = tile(
      source.id,
      source.installed ? `Provider: ${source.name}` : `${source.name} is not installed`,
      <PickerMark
        mark={{ adapterId: source.adapterId, group: source.group }}
        size={17}
        style={colour ? { color: colour } : undefined}
      />,
      () => onShow(source),
      pending || !source.installed || blocked,
      tileTestId(source),
    );
    if (!blocked) return button;
    // A disabled button swallows pointer events, so the explanation rides on a wrapper span.
    return (
      <Hint key={source.id} label={blockedReason} side="top">
        <span data-testid={`composer-adapter-switch-blocked-${source.adapterId}`}>{button}</span>
      </Hint>
    );
  };
  return (
    <div className="mx-2 mt-1.5 mb-3 flex h-[31px] items-center justify-between">
      <div
        role="tablist"
        aria-label="Providers"
        className="flex gap-[1.5px]"
        onKeyDown={(event) => stripKeys(event, onDown)}
      >
        {tile(
          FAVOURITES,
          'Favourites',
          <PickerMark mark="star" size={16} />,
          () => onShow(FAVOURITES),
          pending,
          'composer-model-favourites',
        )}
        {sources.map(sourceTile)}
      </div>
      <button
        type="button"
        aria-label="Add a provider"
        title="Add a provider in Settings"
        data-testid="composer-model-add-provider"
        onClick={onAdd}
        className={cn(TILE, 'text-picker-sub hover:bg-picker-lit hover:text-picker-ink')}
      >
        <Plus aria-hidden className="size-[15px]" strokeWidth={1.5} />
      </button>
    </div>
  );
}
