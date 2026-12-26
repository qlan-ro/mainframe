import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { frequencies, patternFor } from './schedule-patterns';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { SchedulePattern, ScheduleTrigger } from '../contract';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function Days({
  pattern,
  onChange,
  testId,
}: {
  pattern: Extract<SchedulePattern, { type: 'weekly' }>;
  onChange: (p: SchedulePattern) => void;
  testId: string;
}) {
  function toggleDay(day: number) {
    if (pattern.type !== 'weekly') return;
    const days = pattern.days.includes(day)
      ? pattern.days.filter((d) => d !== day)
      : [...pattern.days, day].sort((a, b) => a - b);
    // A weekly schedule with no day would never fire.
    if (days.length === 0) return;
    onChange({ ...pattern, days });
  }

  return (
    <div className="flex flex-wrap gap-1">
      {WEEKDAYS.map((name, day) => {
        const active = pattern.days.includes(day);
        return (
          <button
            key={name}
            type="button"
            data-testid={`${testId}-day-${day}`}
            aria-pressed={active}
            onClick={() => toggleDay(day)}
            className={cn(
              'h-8 w-10 rounded-md border text-xs font-medium focus-visible:focus-line-inset',
              active
                ? 'border-primary/40 bg-primary/10 text-accent-ink'
                : 'border-border text-muted-foreground hover:bg-accent',
            )}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
export interface SchedulePickerProps {
  /** The element that says what is wrong with this trigger, when something is. */
  errorId?: string;
  trigger: ScheduleTrigger;
  onChange: (next: ScheduleTrigger) => void;
  testId: string;
}

export function SchedulePicker({ trigger, onChange, errorId, testId }: SchedulePickerProps) {
  const pattern = trigger.schedule;

  const recurring = useRef<SchedulePattern | null>(null);
  const value = pattern.type === 'every_n_hours' ? String(pattern.n) : pattern.type;
  function emit(schedule: SchedulePattern) {
    onChange({ ...trigger, schedule });
  }
  function choose(id: string) {
    if (id === 'once') recurring.current = pattern;
    const saved = recurring.current;
    emit(pattern.type === 'once' && saved?.type === id ? saved : patternFor(id, pattern));
  }
  const once = pattern.type === 'once';
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Frequency value={value} choose={choose} testId={testId} />
        {'at' in pattern && (
          <>
            <span className="text-control text-muted-foreground">at</span>
            <Input
              type={once ? 'datetime-local' : 'time'}
              aria-label={once ? 'Date and time' : 'Time'}
              aria-required
              aria-invalid={!pattern.at || !!errorId}
              aria-describedby={errorId}
              data-testid={`${testId}-${once ? 'once-at' : 'at'}`}
              className="h-8 w-auto max-w-full"
              value={pattern.at}
              onChange={(e) => {
                if (once || e.target.value) emit({ ...pattern, at: e.target.value });
              }}
            />
          </>
        )}
      </div>
      {pattern.type === 'weekly' && <Days pattern={pattern} onChange={emit} testId={testId} />}
      <label className="flex items-center gap-2.5">
        <Switch
          data-testid={`${testId}-onmissed`}
          checked={trigger.onMissed === 'run_once'}
          onCheckedChange={(checked) => onChange({ ...trigger, onMissed: checked ? 'run_once' : 'skip' })}
        />
        <span className="text-xs text-muted-foreground">If my Mac was off, run when it starts</span>
      </label>
    </>
  );
}

function Frequency({ value, choose, testId }: { value: string; choose: (id: string) => void; testId: string }) {
  return (
    <Select value={value} onValueChange={choose}>
      <SelectTrigger size="sm" aria-label="Frequency" data-testid={`${testId}-frequency`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-auto max-w-72 min-w-(--radix-select-trigger-width)">
        {!frequencies.some(([id]) => id === value) && <SelectItem value={value}>Every {value} hours</SelectItem>}
        {frequencies.map(([id, label]) => (
          <SelectItem key={id} value={id} data-testid={`${testId}-frequency-option-${id}`}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
