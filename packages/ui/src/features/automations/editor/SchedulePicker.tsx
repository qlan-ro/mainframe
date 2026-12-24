/**
 * SchedulePicker — preset, custom and one-off schedules plus the missed-run
 * switch. Every-N-hours exists only as presets, so there is no free number to
 * validate.
 *
 * Mode is local state: a pattern doesn't say which editor wrote it.
 */
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { SchedulePattern, ScheduleTrigger } from '../contract';
import { Segmented } from '@/components/ui/segmented';
import { CustomSchedule } from './CustomSchedule';
import {
  DEFAULT_PRESET,
  SCHEDULE_PRESETS,
  deriveMode,
  labelFor,
  nextFullHour,
  patternId,
  toCustom,
  type ScheduleMode,
} from './schedule-patterns';

const MODES: Array<{ id: ScheduleMode; label: string }> = [
  { id: 'preset', label: 'Preset' },
  { id: 'custom', label: 'Custom' },
  { id: 'once', label: 'One-off' },
];

interface ScheduleFieldProps {
  pattern: SchedulePattern;
  onChange: (next: SchedulePattern) => void;
  testId: string;
}

function PresetSchedule({ pattern, onChange, testId }: ScheduleFieldProps) {
  const currentId = patternId(pattern);
  const presetOptions = SCHEDULE_PRESETS.map((p) => ({ id: patternId(p), label: labelFor(p) }));
  // A saved pattern the curated list doesn't offer still needs an option to select.
  const options = presetOptions.some((o) => o.id === currentId)
    ? presetOptions
    : [{ id: currentId, label: labelFor(pattern) }, ...presetOptions];
  return (
    <Select
      value={currentId}
      onValueChange={(id) => {
        const picked = SCHEDULE_PRESETS.find((p) => patternId(p) === id);
        if (picked) onChange(picked);
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label="Schedule"
        data-testid={`${testId}-preset`}
        className="data-[size=sm]:h-7 w-[230px]"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id} data-testid={`${testId}-preset-option-${option.id}`}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function OnceSchedule({ pattern, onChange, errorId, testId }: ScheduleFieldProps & { errorId?: string }) {
  const at = pattern.type === 'once' ? pattern.at : '';
  return (
    <Input
      type="datetime-local"
      aria-label="Date and time"
      aria-required
      aria-invalid={!at}
      aria-describedby={at ? undefined : errorId}
      data-testid={`${testId}-once-at`}
      value={at}
      onChange={(e) => onChange({ type: 'once', at: e.target.value })}
      className="h-7 w-[200px] px-2.5"
    />
  );
}

export interface SchedulePickerProps {
  /** The element that says what is wrong with this trigger. */
  errorId?: string;
  trigger: ScheduleTrigger;
  onChange: (next: ScheduleTrigger) => void;
  testId: string;
}

export function SchedulePicker({ trigger, onChange, errorId, testId }: SchedulePickerProps) {
  const pattern = trigger.schedule;
  const [mode, setMode] = useState<ScheduleMode>(() => deriveMode(pattern));
  // Looking at One-off must not cost the person the recurring schedule they had.
  const [recurring, setRecurring] = useState<SchedulePattern | null>(null);

  function emit(schedule: SchedulePattern) {
    onChange({ ...trigger, schedule });
  }

  function handleMode(next: ScheduleMode) {
    setMode(next);
    if (next === 'once') {
      setRecurring(pattern);
      emit({ type: 'once', at: nextFullHour() });
      return;
    }
    const base = pattern.type === 'once' ? recurring : pattern;
    const target = next === 'preset' ? (base ?? DEFAULT_PRESET) : toCustom(base ?? pattern);
    if (patternId(target) !== patternId(pattern)) emit(target);
  }

  const field = { pattern, onChange: emit, testId };
  const showsSummary = mode === 'custom' || (mode === 'once' && pattern.type === 'once' && pattern.at !== '');

  return (
    <div className="flex flex-col gap-[9px]">
      <Segmented
        size="sm"
        label="Schedule mode"
        options={MODES.map((option) => ({ ...option, testId: `${testId}-mode-${option.id}` }))}
        value={mode}
        onChange={handleMode}
      />

      {mode === 'preset' && <PresetSchedule {...field} />}
      {mode === 'custom' && <CustomSchedule {...field} pattern={toCustom(pattern)} />}
      {mode === 'once' && <OnceSchedule {...field} errorId={errorId} />}

      {showsSummary && (
        <span data-testid={`${testId}-summary`} className="text-xs text-muted-foreground">
          {labelFor(pattern)}
        </span>
      )}

      <label className="flex items-center gap-2.5">
        <Switch
          data-testid={`${testId}-onmissed`}
          checked={trigger.onMissed === 'run_once'}
          onCheckedChange={(checked) => onChange({ ...trigger, onMissed: checked ? 'run_once' : 'skip' })}
        />
        <span className="text-xs text-muted-foreground">If my Mac was off, run when it starts</span>
      </label>
    </div>
  );
}
