/**
 * The type / priority / status trio. Split out so the modal stays readable,
 * not because the three fields differ from one another.
 */
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { TodoPriority, TodoStatus, TodoType } from '@/lib/api/todos';
import { PRIORITIES, PRIORITY_NAMES, STATUSES, STATUS_NAMES, TYPES, TYPE_NAMES } from '../task-names';

interface EnumFieldProps<T extends string> {
  label: string;
  testId: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}

function EnumField<T extends string>({ label, testId, options, names, value, onChange }: EnumFieldProps<T>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger data-testid={testId} size="sm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {names[option]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface TaskSelectFieldsProps {
  type: TodoType;
  onTypeChange: (value: TodoType) => void;
  priority: TodoPriority;
  onPriorityChange: (value: TodoPriority) => void;
  status: TodoStatus;
  onStatusChange: (value: TodoStatus) => void;
}

export function TaskSelectFields({
  type,
  onTypeChange,
  priority,
  onPriorityChange,
  status,
  onStatusChange,
}: TaskSelectFieldsProps) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <EnumField
        label="Type"
        testId="tasks-edit-type"
        options={TYPES}
        names={TYPE_NAMES}
        value={type}
        onChange={onTypeChange}
      />
      <EnumField
        label="Priority"
        testId="tasks-edit-priority"
        options={PRIORITIES}
        names={PRIORITY_NAMES}
        value={priority}
        onChange={onPriorityChange}
      />
      <EnumField
        label="Status"
        testId="tasks-edit-status"
        options={STATUSES}
        names={STATUS_NAMES}
        value={status}
        onChange={onStatusChange}
      />
    </div>
  );
}
