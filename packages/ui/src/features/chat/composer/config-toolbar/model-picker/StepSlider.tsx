'use client';

/**
 * One discrete track for effort and permissions. A solid thumb is what applies, a dashed one is
 * inherited, and an outline marks a stop asked for but not applied yet (arrow keys, or a change
 * waiting on its warning). Dragging previews; release sends one change.
 */
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStepSlider } from './use-step-slider';

export interface SliderStop {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: 'warning';
}

export type SliderLook = 'set' | 'inherit' | 'unknown' | 'locked';

export interface StepSliderProps {
  testId: string;
  /** Each stop's name carries `${stopTestIdPrefix}${stop.id}`. */
  stopTestIdPrefix: string;
  label: string;
  stops: SliderStop[];
  value: string | null;
  look?: SliderLook;
  /** A stop waiting on a question elsewhere. */
  pending?: string | null;
  disabled?: boolean;
  /** Picking the applied stop again commits it, as it always does for an inherited one. */
  resendsSame?: boolean;
  describedBy?: string;
  /** The stop under the pointer, whose name and icon stand out. */
  pointed?: string | null;
  /** Arrow keys asked for a stop, or took it back. */
  onHover?: (id: string | null) => void;
  onAsk?: (id: string | null) => void;
  sent?: () => string | null | undefined;
  onCommit: (id: string) => void;
  /** From the track's ends to the middle of the first and last stop. With more than half a thumb, every name is centred. */
  edge?: number;
}

const HALF_THUMB = 12.5;
const at = (index: number, count: number) => (count > 1 ? index / (count - 1) : 0);
const pos = (value: number): CSSProperties => ({ '--i': value }) as CSSProperties;
const KNOB = 'absolute top-[3px] flex size-[19px] items-center justify-center rounded-[7px]';
const ON_TRACK = 'left-[calc(var(--edge)-9.5px+(100%-2*var(--edge))*var(--i))]';

/** Every name up to six stops; from seven on, the ends and the one shown. */
const named = (index: number, count: number, shown: number) =>
  count <= 6 || index === 0 || index === count - 1 || index === shown;
/** A compact picker names the shown stop and only the ends that cannot collide with it. */
const compactName = (index: number, count: number, shown: number) =>
  (index === 0 || index === count - 1) && Math.abs(index - shown) > 1;

function useSliderPosition(props: StepSliderProps, look: SliderLook, locked: boolean) {
  const { stops, value, disabled = false } = props;
  const count = stops.length;
  const index = stops.findIndex((stop) => stop.id === value);
  const slider = useStepSlider({
    count,
    index,
    disabled: disabled || locked,
    edge: props.edge ?? HALF_THUMB,
    resendsSame: props.resendsSame || look === 'inherit',
    sent: () => {
      const id = props.sent?.();
      return stops.findIndex((stop) => stop.id === id);
    },
    commit: (to) => props.onCommit(stops[to]!.id),
  });
  const { drag, asked } = slider;
  const { onAsk } = props;
  const askedId = asked == null ? null : (stops[asked]?.id ?? null);
  useEffect(() => onAsk?.(askedId), [askedId, onAsk]);
  const pendingIndex = props.pending ? stops.findIndex((stop) => stop.id === props.pending) : -1;
  const askIndex = asked ?? (pendingIndex >= 0 ? pendingIndex : -1);
  const shown = drag != null ? Math.round(drag * (count - 1)) : askIndex >= 0 ? askIndex : index;
  const applied = drag != null ? stops[shown] : stops[index];
  return { ...slider, count, index, askIndex, shown, applied, progress: drag ?? at(index, count) };
}

export function StepSlider(props: StepSliderProps) {
  const { stops, look = 'set', disabled = false, edge = HALF_THUMB } = props;
  const locked = look === 'locked';
  const { track, handlers, send, drag, asked, count, index, askIndex, shown, applied, progress } = useSliderPosition(
    props,
    look,
    locked,
  );
  const tone = applied?.tone;
  const pointed = drag == null && !disabled && !locked ? stops.findIndex((stop) => stop.id === props.pointed) : -1;
  const outlined = askIndex >= 0 ? askIndex : pointed !== index ? pointed : -1;
  return (
    <div
      data-testid={props.testId}
      data-look={look}
      className="group/step"
      style={{ '--edge': `${edge}px` } as CSSProperties}
      onPointerLeave={() => props.onHover?.(null)}
    >
      <div
        ref={track}
        onPointerMoveCapture={(event) => {
          if (!props.onHover) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left - edge) / (rect.width - 2 * edge)));
          props.onHover(stops[Math.round(fraction * (count - 1))]?.id ?? null);
        }}
        role="slider"
        tabIndex={locked ? -1 : 0}
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={count - 1}
        aria-valuenow={shown >= 0 ? shown : undefined}
        aria-valuetext={stops[shown]?.label ?? 'Not set'}
        aria-orientation="horizontal"
        aria-disabled={disabled || locked || undefined}
        aria-describedby={props.describedBy}
        data-testid={`${props.testId}-track`}
        data-holds-escape={asked != null || undefined}
        style={pos(progress)}
        className={cn(
          'relative h-[25px] touch-none rounded-[13px] bg-picker-track select-none focus-visible:focus-line',
          locked || disabled ? 'cursor-default' : 'cursor-pointer',
        )}
        {...handlers}
      >
        {(look === 'set' || look === 'locked' || drag != null) && index >= 0 && (
          <Fill tone={tone} dragging={drag != null} />
        )}
        <StopMarks stops={stops} index={index} shown={shown} dragging={drag != null} />
        {outlined >= 0 && drag == null && (
          <AskKnob
            testId={`${props.testId}-${askIndex >= 0 ? 'ask' : 'pointed'}`}
            stop={stops[outlined]!}
            place={at(outlined, count)}
          />
        )}
        {index >= 0 && look !== 'unknown' && (
          <Thumb look={look} tone={tone} dragging={drag != null} icon={applied?.icon} />
        )}
      </div>
      <Names
        {...props}
        send={send}
        count={count}
        shown={pointed >= 0 ? pointed : look === 'unknown' ? -1 : shown}
        tone={pointed >= 0 && pointed !== index ? undefined : tone}
      />
    </div>
  );
}

function Fill({ tone, dragging }: { tone?: string; dragging: boolean }) {
  return (
    <i
      aria-hidden
      className={cn(
        'absolute inset-y-0 left-[calc(var(--edge)-12.5px)] w-[calc(25px+(100%-2*var(--edge))*var(--i))] rounded-[13px]',
        tone
          ? 'bg-warning-surface ring-1 ring-warning-border ring-inset'
          : 'bg-linear-to-r from-picker-fill-from to-picker-fill-to',
        !dragging && 'transition-[width] duration-150 ease-out motion-reduce:transition-none',
      )}
    />
  );
}

interface StopMarksProps {
  stops: SliderStop[];
  index: number;
  shown: number;
  dragging: boolean;
}

function StopMarks({ stops, index, shown, dragging }: StopMarksProps) {
  return stops.map((stop, i) => (
    <i
      key={stop.id}
      aria-hidden
      style={pos(at(i, stops.length))}
      className={cn(KNOB, ON_TRACK, stop.icon ? 'text-picker-mark' : 'text-picker-stop')}
    >
      {stop.icon ?? <span className="size-1 rounded-full bg-picker-stop" />}
      {dragging && i === index && shown !== index && (
        <span className="absolute inset-0 rounded-[7px] border border-picker-stop" />
      )}
    </i>
  ));
}

function AskKnob({ testId, stop, place }: { testId: string; stop: SliderStop; place: number }) {
  return (
    <i
      aria-hidden
      data-testid={testId}
      style={pos(place)}
      className={cn(
        KNOB,
        ON_TRACK,
        'border-[1.5px]',
        stop.tone ? 'border-warning-dot text-warning' : 'border-picker-ink text-picker-ink',
      )}
    >
      {stop.icon}
    </i>
  );
}

function Thumb({
  look,
  tone,
  dragging,
  icon,
}: {
  look: SliderLook;
  tone?: string;
  dragging: boolean;
  icon?: ReactNode;
}) {
  return (
    <i
      aria-hidden
      data-testid="step-slider-thumb"
      className={cn(
        KNOB,
        ON_TRACK,
        look === 'inherit'
          ? 'border-[1.5px] border-dashed border-picker-sub bg-picker text-picker-sub'
          : 'bg-picker-knob text-picker-knob-ink shadow-picker-knob',
        look === 'locked' && 'text-picker-mark',
        tone && 'text-warning',
        !dragging && 'transition-[left] duration-150 ease-out motion-reduce:transition-none',
      )}
    >
      {look === 'locked' ? <Lock className="size-3" /> : icon}
    </i>
  );
}

function Names({
  stops,
  count,
  shown,
  tone,
  value,
  stopTestIdPrefix,
  disabled,
  look,
  onHover,
  send,
  edge = HALF_THUMB,
}: StepSliderProps & { count: number; shown: number; tone?: string; send: (index: number) => void }) {
  const inert = disabled || look === 'locked';
  const centred = edge > HALF_THUMB;
  return (
    <div aria-hidden className="relative mt-1.5 h-4 text-xs/4 text-picker-sub">
      {stops.map((stop, i) =>
        named(i, count, shown) ? (
          <span
            key={stop.id}
            data-testid={`${stopTestIdPrefix}${stop.id}`}
            data-state={stop.id === value ? 'checked' : 'unchecked'}
            style={pos(at(i, count))}
            onPointerEnter={() => onHover?.(stop.id)}
            onClick={() => !inert && send(i)}
            className={cn(
              'absolute whitespace-nowrap',
              i === 0 && !centred
                ? 'left-0.5'
                : i === count - 1 && !centred
                  ? 'right-0.5'
                  : 'left-[calc(var(--edge)+(100%-2*var(--edge))*var(--i))] -translate-x-1/2',
              !inert && 'cursor-pointer',
              i === shown
                ? cn('font-semibold text-picker-ink', tone && 'text-warning')
                : !compactName(i, count, shown) && '@max-[310px]/picker:hidden',
            )}
          >
            {stop.label}
          </span>
        ) : null,
      )}
    </div>
  );
}
