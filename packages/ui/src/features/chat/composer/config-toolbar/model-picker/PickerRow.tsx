'use client';

/**
 * One 32 px model row: a check beside the selected model, and on the lit row the
 * level a pick gives with its bars, or Default when the provider settles it. Only a bar picks the
 * model at a level; the rest of the row picks it alone. The star keeps the model in Favourites
 * (⌘D, or Ctrl+D off the Mac).
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { Spinner } from '@/components/ui/spinner';
import { Check, Lock } from 'lucide-react';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { PickerMark, type MarkKind } from './PickerMark';
import { FAVOURITE_CHORD } from './picker-keys';
import { effortLevels, effortName, type RowEffort } from './picker-effort';
import type { PickerRow as Row } from './picker-catalog';

export interface PickerRowProps {
  row: Row;
  /** Its provider, where the list mixes several. */
  mark?: MarkKind;
  selected: boolean;
  /** The model still running while a change waits for its answer. */
  inUse: boolean;
  lit: boolean;
  /** Takes part in the tab order: the lit row, else the selected one. */
  tabbable: boolean;
  pending: boolean;
  /** Another pick is out, or this provider cannot be switched to now. */
  inactive: boolean;
  effort: RowEffort;
  sweep: EffortLevel | null;
  favourite: boolean;
  onPick: (level?: EffortLevel) => void;
  onSweep: (level: EffortLevel | null) => void;
  onFavourite: () => void;
}

export function PickerRow(props: PickerRowProps) {
  const { row, selected, lit, pending, inactive } = props;
  const { model } = row;
  const description = [model.label, model.description].filter(Boolean).join(' — ');
  return (
    <div
      role="option"
      aria-selected={selected}
      aria-disabled={inactive || undefined}
      aria-label={selected ? `${model.label}, selected` : model.label}
      aria-keyshortcuts="Meta+D Control+D"
      tabIndex={props.tabbable ? 0 : -1}
      data-row-key={row.key}
      data-testid={`composer-model-select-option-${model.id}`}
      data-lit={lit || undefined}
      onMouseDown={(event) => inactive && event.preventDefault()}
      onClick={() => !inactive && props.onPick()}
      className={cn(
        'flex h-8 shrink-0 cursor-default items-center rounded-[7px] pr-2.5 pl-[15px] text-row font-medium select-none focus-visible:focus-line-inset',
        lit && 'bg-picker-lit',
        inactive && !pending && 'opacity-50',
      )}
    >
      <span className="mr-[7.5px] flex w-4 justify-center shrink-0 text-picker-mark">
        {pending ? (
          <Spinner aria-hidden role="presentation" className="size-3.5" />
        ) : selected ? (
          <Check aria-hidden className="size-3.5" />
        ) : null}
      </span>
      {props.mark && <PickerMark mark={props.mark} size={14} className="mr-2 shrink-0" />}
      <FadeLabel tooltip={description} className="tracking-tight">
        {model.label}
      </FadeLabel>
      {props.inUse && !lit && (
        <span className="ml-auto shrink-0 pl-2 text-meta font-normal text-picker-sub">in use</span>
      )}
      {lit && <Levels {...props} />}
      {lit && <FavouriteStar {...props} />}
    </div>
  );
}

const levelsShown = ({ row }: PickerRowProps) => effortLevels(row.model).length > 0;

function FavouriteStar(props: PickerRowProps) {
  return (
    <Hint fixedChord={FAVOURITE_CHORD} label={`${props.favourite ? 'Remove from' : 'Add to'} Favourites`}>
      <span
        aria-hidden
        data-testid={`composer-model-favourite-${props.row.model.id}`}
        onClick={(event) => {
          event.stopPropagation();
          props.onFavourite();
        }}
        className={cn(
          'ml-2 flex shrink-0 cursor-pointer',
          props.favourite ? 'text-picker-ink' : 'text-picker-mark hover:text-picker-ink',
          !levelsShown(props) && 'ml-auto',
        )}
      >
        <PickerMark
          mark="star"
          size={14}
          className={props.favourite ? undefined : 'fill-none stroke-current stroke-2'}
        />
      </span>
    </Hint>
  );
}

type BarMode = 'sweep' | 'inherited' | 'set';

const BAR_TONE: Record<BarMode, string> = { sweep: 'bg-picker-ink', inherited: 'bg-picker-mark', set: 'bg-picker-lav' };

function Levels({ row, effort, sweep, inactive, onPick, onSweep }: PickerRowProps) {
  const levels = effortLevels(row.model);
  if (levels.length === 0) return null;
  const shown = sweep ?? effort.level;
  const mode: BarMode = sweep ? 'sweep' : effort.inherited ? 'inherited' : 'set';
  const index = shown ? levels.indexOf(shown) : -1;
  return (
    <span
      data-testid={`composer-model-${row.model.id}-levels`}
      className={cn(
        'ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-meta/4 text-picker-sub motion-safe:animate-in motion-safe:fade-in-0',
        mode === 'sweep' && 'text-picker-ink',
      )}
    >
      <span className="flex min-w-16 items-center justify-end gap-1">
        {effort.locked && <Lock aria-hidden className="size-3" />}
        {shown ? effortName(shown) : 'Default'}
      </span>
      {!effort.locked && levels.length > 1 && (
        <span className="flex h-8" onPointerLeave={() => onSweep(null)}>
          {levels.map((level, i) => (
            <span
              key={level}
              data-testid={`composer-model-${row.model.id}-bar-${level}`}
              onPointerEnter={() => onSweep(level)}
              onClick={(event) => {
                event.stopPropagation();
                if (!inactive) onPick(level);
              }}
              className="flex h-8 w-[9px] cursor-pointer items-end justify-center pb-[9px]"
            >
              <b
                style={{ height: 5 + Math.round((9 * i) / (levels.length - 1)) }}
                className={cn('w-[3px] rounded-[1.5px]', i > index ? 'bg-picker-rest' : BAR_TONE[mode])}
              />
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
