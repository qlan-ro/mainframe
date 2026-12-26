'use client';

/**
 * The model in use, by name, over its effort slider. A chosen level is a solid thumb, and "Use
 * default" gives it up; an inherited one is dashed and says who set it. Ultracode locks the level.
 * A model with no levels, or one, keeps the same height so nothing below moves.
 */
import { Hint } from '@/components/ui/hint';
import { FadeLabel } from '@/components/ui/fade-label';
import { useState, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import type { AdapterModel, EffortLevel } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { PickerMark } from './PickerMark';
import { StepSlider, type SliderLook } from './StepSlider';
import { currentEffort, defaultEffort, effortLevels, effortName, effortOrigin } from './picker-effort';
import type { ModelPickerProps } from './picker-props';

interface EffortSectionProps {
  props: ModelPickerProps;
  model: AdapterModel;
  provider: string;
  group?: string;
  busy: boolean;
}

const Keys = () => (
  <>
    <kbd className="rounded-[4px] bg-code-surface px-1 font-mono text-xs/[15px]">↵</kbd> apply{' '}
    <kbd className="rounded-[4px] bg-code-surface px-1 font-mono text-xs/[15px]">esc</kbd> undo
  </>
);

export function EffortSection({ props, model, provider, group, busy }: EffortSectionProps) {
  const { chat, providerDefaults } = props;
  const [asking, setAsking] = useState(false);
  const levels = effortLevels(model);
  const { level, locked, inherited } = currentEffort(chat, model, providerDefaults);
  const look: SliderLook = locked ? 'locked' : level == null ? 'unknown' : inherited ? 'inherit' : 'set';

  const origin = effortOrigin(chat, providerDefaults, provider);

  const side = locked ? (
    'Set by Ultracode'
  ) : asking ? (
    <Keys />
  ) : inherited || level == null ? (
    origin
  ) : (
    <ResetEffort props={props} model={model} origin={origin} busy={busy} />
  );

  return (
    <div
      data-testid={`composer-model-${model.id}-tuning`}
      aria-busy={busy || undefined}
      className={cn(
        'group/tune flex min-h-[94px] flex-col px-3 pt-[9px] pb-[11px]',
        busy && 'pointer-events-none opacity-50',
      )}
    >
      <EffortHeading mark={{ adapterId: chat.adapterId, group }} label={model.label} side={levels.length > 1 && side} />
      {levels.length < 2 ? (
        <NoLevels testId={`composer-model-${model.id}-effort`} levels={levels} />
      ) : (
        <StepSlider
          testId={`composer-model-${model.id}-effort`}
          stopTestIdPrefix={`composer-model-${model.id}-effort-`}
          label={`Effort for ${model.label}`}
          stops={levels.map((id) => ({ id, label: effortName(id) }))}
          value={level}
          look={look}
          pending={null}
          disabled={busy}
          onAsk={(asked) => setAsking(asked != null)}
          onCommit={(id) => props.setEffort(id as EffortLevel)}
        />
      )}
    </div>
  );
}

type ResetEffortProps = Pick<EffortSectionProps, 'props' | 'model' | 'busy'> & { origin: string };

function ResetEffort({ props, model, origin, busy }: ResetEffortProps) {
  const fallback = defaultEffort(props.chat, model, props.providerDefaults);
  return (
    <Hint
      label={
        fallback &&
        `${effortName(fallback)}, ${origin === 'Model default' ? 'the model default' : origin.toLowerCase()}`
      }
    >
      <button
        type="button"
        data-testid={`composer-model-${model.id}-effort-reset`}
        disabled={busy}
        onClick={() => props.setEffort(null)}
        className="-mr-1 flex h-5 items-center gap-1 rounded-[5px] px-1 text-picker-sub opacity-0 group-focus-within/tune:opacity-100 group-hover/tune:opacity-100 hover:bg-picker-lit hover:text-picker-ink focus-visible:focus-line focus-visible:opacity-100"
      >
        <RotateCcw aria-hidden className="size-3" />
        Use default
      </button>
    </Hint>
  );
}

interface EffortHeadingProps {
  mark: { adapterId: string; group?: string };
  label: string;
  /** Who set the level, or how to give it up; false when the model has no scale. */
  side: ReactNode;
}

function EffortHeading({ mark, label, side }: EffortHeadingProps) {
  return (
    <div className="mb-[7px] flex h-5 items-center gap-2 text-meta text-picker-sub">
      <span className="flex min-w-0 flex-1 items-center gap-[5px]">
        <PickerMark mark={mark} size={15} className="text-picker-mark" />
        <FadeLabel data-testid="composer-model-caption" className="text-row font-medium">
          {label}
        </FadeLabel>
      </span>
      {side !== false && (
        <span data-testid="composer-model-effort-origin" className="shrink-0">
          {side}
        </span>
      )}
    </div>
  );
}

function NoLevels({ testId, levels }: { testId: string; levels: EffortLevel[] }) {
  return (
    <div data-testid={testId} data-look="off">
      <div className="flex h-[25px] items-center justify-center rounded-[13px] bg-picker-track text-meta text-picker-sub">
        {levels.length === 0 ? 'No effort levels' : `${effortName(levels[0]!)} is the only level`}
      </div>
      <div className="mt-1.5 h-4" />
    </div>
  );
}
