/** CustomSchedule — a recurring schedule's frequency, weekdays and time. */
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { RecurringPattern } from './schedule-patterns';

const FREQUENCIES: Array<{ value: RecurringPattern['type']; label: string }> = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Weekly' },
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CustomSchedule({
  pattern,
  onChange,
  testId,
}: {
  pattern: RecurringPattern;
  onChange: (next: RecurringPattern) => void;
  testId: string;
}) {
  function handleFrequency(next: RecurringPattern['type']) {
    if (next === pattern.type) return;
    if (next === 'weekly') {
      onChange({ type: 'weekly', days: [1], at: pattern.at });
      return;
    }
    onChange({ type: next, at: pattern.at });
  }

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
    <div className="flex flex-wrap items-center gap-1.5">
      <Select value={pattern.type} onValueChange={(next) => handleFrequency(next as RecurringPattern['type'])}>
        <SelectTrigger
          size="sm"
          aria-label="Frequency"
          data-testid={`${testId}-frequency`}
          className="data-[size=sm]:h-7 w-[124px]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FREQUENCIES.map((frequency) => (
            <SelectItem
              key={frequency.value}
              value={frequency.value}
              data-testid={`${testId}-frequency-option-${frequency.value}`}
            >
              {frequency.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {pattern.type === 'weekly' && (
        <div className="flex gap-1">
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
                  'h-[28px] w-[34px] rounded-md border-[0.5px] text-xs font-medium',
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
      )}
      <Input
        type="time"
        aria-label="Time"
        data-testid={`${testId}-at`}
        value={pattern.at}
        // An empty field is a half-typed time, not a schedule — keep the last
        // valid one rather than writing `at: ''`, which saves and never fires.
        onChange={(e) => e.target.value && onChange({ ...pattern, at: e.target.value })}
        className="h-7 w-[108px] px-2.5"
      />
    </div>
  );
}
