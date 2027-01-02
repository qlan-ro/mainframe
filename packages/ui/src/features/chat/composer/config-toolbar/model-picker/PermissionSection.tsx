'use client';

/**
 * The permission mode as one slider, least to most permissive: the same section from the
 * composer's permissions control, the model menu's footer chip and the narrow chip's menu. An icon,
 * a name and a sentence carry each mode; amber only adds to them. Unattended asks first: the
 * outline marks the request until the question is answered.
 */
import { useId, useState } from 'react';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import { MenuStrip } from '@/components/ui/menu-search';
import { cn } from '@/lib/utils';
import { PERMISSION_MODES, permissionLabel } from '../permission-modes';
import { StepSlider, type SliderStop } from './StepSlider';
import type { PermissionControl } from './picker-props';

const description = (mode: ExecutionMode) =>
  PERMISSION_MODES.find((m) => m.id === mode)?.description ?? permissionLabel(mode);

interface PermissionSectionProps {
  control: PermissionControl;
  /** It is the whole window, so its name stands on the window's first line. */
  alone?: boolean;
}

export function PermissionSection({ control, alone }: PermissionSectionProps) {
  const [hover, setHover] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const preview = (asked ?? hover) as ExecutionMode | null;
  const describe = (mode: ExecutionMode) =>
    mode === 'acceptEdits' && control.adapterId === 'codex'
      ? 'Runs commands in the project folder, else asks'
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
    <div data-testid="composer-permission-section">
      <MenuStrip className={cn('text-picker-ink', alone ? 'mb-3.5 border-picker-hair' : 'h-10 border-0')}>
        <span className="flex-1">Permissions</span>
        {control.requestedPlanning && (
          <span data-testid="composer-permission-planning-note" className="text-meta font-normal text-picker-sub">
            After the plan
          </span>
        )}
      </MenuStrip>
      <div className="px-3.5 pb-3.5">
        <StepSlider
          testId="composer-permission-slider"
          stopTestIdPrefix="composer-permission-mode-select-option-"
          label="Permissions"
          edge={32}
          stops={stops}
          value={control.requested}
          pending={control.asking ? 'yolo' : null}
          resendsSame={control.resendsSame}
          onAsk={setAsked}
          pointed={hover}
          onHover={setHover}
          describedBy={hintId}
          sent={control.sent}
          onCommit={(id) => control.onSelect(id as ExecutionMode)}
        />
        <p
          id={hintId}
          className={cn('mt-2 text-meta/4 text-picker-sub', differs && !control.requestedPlanning && 'text-warning')}
        >
          {line}
        </p>
      </div>
    </div>
  );
}
