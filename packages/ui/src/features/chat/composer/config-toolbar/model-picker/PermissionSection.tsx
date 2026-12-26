'use client';

/**
 * The permission mode as one slider, least to most permissive: the same section from the
 * composer's permissions control, the model menu's footer chip and the narrow chip's menu. An icon,
 * a name and a sentence carry each mode; amber only adds to them. Unattended asks first: the
 * outline marks the request until the question is answered.
 */
import { useId, useState } from 'react';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { PERMISSION_MODES, permissionLabel } from '../permission-modes';
import { StepSlider, type SliderStop } from './StepSlider';
import type { PermissionControl } from './picker-props';

const description = (mode: ExecutionMode) =>
  PERMISSION_MODES.find((m) => m.id === mode)?.description ?? permissionLabel(mode);

export function PermissionSection({ control, className }: { control: PermissionControl; className?: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const preview = (asked ?? hover) as ExecutionMode | null;
  const describe = (mode: ExecutionMode) =>
    mode === 'acceptEdits' && control.adapterId === 'codex'
      ? 'Edits and commands in the project folder run without asking, others ask first'
      : mode === 'acceptEdits' && control.adapterId === 'claude'
        ? 'Edits and some safe commands run without asking'
        : description(mode);
  const hintId = useId();
  const stops: SliderStop[] = PERMISSION_MODES.filter((m) => m.id !== 'auto' || control.autoAllowed).map((m) => ({
    id: m.id,
    label: m.label,
    icon: <m.Icon className="size-3.5" strokeWidth={1.5} />,
    tone: m.tone ? 'warning' : undefined,
  }));
  const differs = control.mode !== control.requested || control.planning !== control.requestedPlanning;
  const line = preview
    ? describe(preview) + '.'
    : control.requestedPlanning
      ? `${describe(control.requested)}, after the plan.`
      : differs
        ? `This session is running as ${permissionLabel(control.mode)}.`
        : `${describe(control.requested)}.`;
  return (
    <div data-testid="composer-permission-section" className={cn('px-3 py-2.5', className)}>
      <div className="mb-[7px] flex h-5 items-center gap-2 text-meta text-picker-sub">
        <span className="flex-1 text-small font-semibold">Permissions</span>
        {control.requestedPlanning && <span data-testid="composer-permission-planning-note">After the plan</span>}
      </div>
      <StepSlider
        testId="composer-permission-slider"
        stopTestIdPrefix="composer-permission-mode-select-option-"
        label="Permissions"
        stops={stops}
        value={control.requested}
        pending={control.asking ? 'yolo' : null}
        resendsSame={control.resendsSame}
        onAsk={setAsked}
        onHover={setHover}
        describedBy={hintId}
        onCommit={(id) => control.onSelect(id as ExecutionMode)}
      />
      <p
        id={hintId}
        className={cn('mt-2 text-meta/4 text-picker-sub', differs && !control.requestedPlanning && 'text-warning')}
      >
        {line}
      </p>
    </div>
  );
}
