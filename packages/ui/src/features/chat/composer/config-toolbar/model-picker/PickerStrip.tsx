'use client';

/**
 * The strip under the search: Favourites, one tile per provider and per endpoint group, and +
 * to add a provider in Settings. The tile shown sits on a blue tile. Before the first message a
 * provider tile picks that provider; after it, a tile only browses. A blocked switch turns the
 * other providers off and says why.
 */
import { FadeName } from '@/features/chat/parts/FadeName';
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

export function PickerStrip({ sources, shownId, pending, onShow, onAdd, onDown, ...rest }: PickerStripProps) {
  return (
    <div className="mx-2 mt-1.5 mb-3 flex h-[31px] items-center justify-between">
      <div
        role="tablist"
        aria-label="Providers"
        className="flex gap-[1.5px]"
        onKeyDown={(event) => stripKeys(event, onDown)}
      >
        <StripTile
          id={FAVOURITES}
          label="Favourites"
          on={shownId === FAVOURITES}
          off={pending}
          testId="composer-model-favourites"
          onClick={() => onShow(FAVOURITES)}
        >
          <PickerMark mark="star" size={16} />
        </StripTile>
        {sources.map((source) => (
          <SourceTile key={source.id} source={source} shownId={shownId} pending={pending} onShow={onShow} {...rest} />
        ))}
      </div>
      <Hint label="Add a provider in Settings" side="top">
        <button
          type="button"
          aria-label="Add a provider"
          data-testid="composer-model-add-provider"
          onClick={onAdd}
          className={cn(TILE, 'text-picker-sub hover:bg-picker-lit hover:text-picker-ink')}
        >
          <Plus aria-hidden className="size-[15px]" strokeWidth={1.5} />
        </button>
      </Hint>
    </div>
  );
}

type SourceTileProps = Pick<PickerStripProps, 'shownId' | 'activeId' | 'pending' | 'blockedReason' | 'onShow'> & {
  source: PickerSource;
};

function SourceTile({ source, shownId, activeId, pending, blockedReason, onShow }: SourceTileProps) {
  const blocked = blockedReason != null && source.adapterId !== activeId;
  const colour = source.id !== shownId && !source.group ? providerMarkColor(source.adapterId) : null;
  return (
    <StripTile
      reason={
        blocked ? { text: blockedReason, testId: `composer-adapter-switch-blocked-${source.adapterId}` } : undefined
      }
      id={source.id}
      label={source.installed ? `Provider: ${source.name}` : `${source.name} is not installed`}
      on={source.id === shownId}
      off={pending || !source.installed || blocked}
      testId={tileTestId(source)}
      onClick={() => onShow(source)}
    >
      <PickerMark
        mark={{ adapterId: source.adapterId, group: source.group }}
        size={17}
        style={colour ? { color: colour } : undefined}
      />
      {source.id === shownId && <FadeName className="max-w-28 text-xs">{source.name}</FadeName>}
    </StripTile>
  );
}

interface StripTileProps {
  id: string;
  label: string;
  on: boolean;
  off: boolean;
  reason?: { text: string; testId: string };
  testId: string;
  onClick: () => void;
  children: ReactNode;
}

function StripTile({ id, label, on, off, reason, testId, onClick, children }: StripTileProps) {
  return (
    // A disabled button swallows pointer events, so the label rides on a span around it.
    <Hint label={reason?.text ?? label} side="top">
      <span className="inline-flex" data-testid={reason?.testId}>
        <button
          type="button"
          role="tab"
          aria-selected={on}
          aria-label={label}
          tabIndex={on ? 0 : -1}
          disabled={off}
          data-testid={testId}
          onClick={onClick}
          className={cn(
            TILE,
            on
              ? 'w-auto min-w-[33px] gap-1.5 bg-picker-tile px-2 text-picker-tile-ink'
              : 'hover:bg-picker-lit disabled:opacity-35 disabled:hover:bg-transparent',
            !on && id === FAVOURITES && 'text-picker-ink disabled:opacity-100',
          )}
        >
          {children}
        </button>
      </span>
    </Hint>
  );
}
