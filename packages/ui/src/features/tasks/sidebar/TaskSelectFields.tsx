/** Status, type and priority. A few choices stand side by side; more, or grouped ones, open as a list. */
import { Segmented } from '@/components/ui/segmented';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectGroup,
  SelectLabel,
  SelectSeparator,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { TodoPriority, TodoType } from '@/lib/api/todos';
import {
  PRIORITIES,
  PRIORITY_NAMES,
  STATUSES,
  STATE_NAMES,
  RESOLUTION_NAMES,
  type TaskState,
  TYPES,
  TYPE_NAMES,
} from '../task-names';

/** The ways to close a task without doing it, below the three states. */
export function CloseAsOptions() {
  return (
    <>
      <SelectSeparator />
      <SelectGroup>
        <SelectLabel>Close as</SelectLabel>
        {Object.entries(RESOLUTION_NAMES).map(([key, name]) => (
          <SelectItem data-testid={'tasks-edit-status-' + key} key={key} value={key}>
            {name}
          </SelectItem>
        ))}
      </SelectGroup>
    </>
  );
}

interface EnumFieldProps<T extends string> {
  children?: React.ReactNode;
  label: string;
  testId: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}

function EnumField<T extends string>({ label, testId, options, names, value, onChange, children }: EnumFieldProps<T>) {
  return (
    <div className="flex min-w-32 flex-1 flex-col gap-1.5">
      <Label>{label}</Label>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger aria-label={label} data-testid={testId} size="sm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem data-testid={testId + '-' + option} key={option} value={option}>
              {names[option]}
            </SelectItem>
          ))}
          {children}
        </SelectContent>
      </Select>
    </div>
  );
}

function ChoiceField<T extends string>({ label, testId, options, names, value, onChange }: EnumFieldProps<T>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <Segmented
        label={label}
        testId={testId}
        options={options.map((id) => ({ id, label: names[id], testId: testId + '-' + id }))}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

interface TaskSelectFieldsProps {
  type: TodoType;
  onTypeChange: (value: TodoType) => void;
  priority: TodoPriority;
  onPriorityChange: (value: TodoPriority) => void;
  canResolve?: boolean;
  status: TaskState;
  onStatusChange: (value: TaskState) => void;
}

export function TaskSelectFields({
  type,
  onTypeChange,
  priority,
  onPriorityChange,
  canResolve = true,
  status,
  onStatusChange,
}: TaskSelectFieldsProps) {
  const state = {
    label: 'Status',
    testId: 'tasks-edit-status',
    options: STATUSES,
    names: STATE_NAMES,
    value: status,
    onChange: onStatusChange,
  };
  return (
    <div className="flex flex-wrap gap-3">
      {canResolve ? (
        <EnumField {...state}>
          <CloseAsOptions />
        </EnumField>
      ) : (
        <ChoiceField {...state} />
      )}
      <EnumField
        label="Type"
        testId="tasks-edit-type"
        options={TYPES}
        names={TYPE_NAMES}
        value={type}
        onChange={onTypeChange}
      />
      <ChoiceField
        label="Priority"
        testId="tasks-edit-priority"
        options={PRIORITIES}
        names={PRIORITY_NAMES}
        value={priority}
        onChange={onPriorityChange}
      />
    </div>
  );
}
