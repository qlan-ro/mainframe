import type { Todo, UpdateTodoInput } from '@/lib/api/todos';
import { TaskStatusIcon } from '../projects/page/TaskStatusIcon';
import { FieldMenu } from './FieldMenu';
import { CloseAsOptions } from './sidebar/TaskSelectFields';
import {
  PRIORITIES,
  PRIORITY_NAMES,
  STATE_NAMES,
  STATUSES,
  statusInput,
  TYPE_NAMES,
  TYPES,
  type TaskState,
} from './task-names';

/** What can be changed while reading a task. Each pick is saved at once. */
export function TaskMenus({ todo, save }: { todo: Todo; save: (change: UpdateTodoInput) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <FieldMenu
        label="Status"
        testId="tasks-edit-status"
        options={STATUSES as readonly TaskState[]}
        names={STATE_NAMES}
        value={todo.resolution ?? todo.status}
        onChange={(status) => save(statusInput(status))}
        icon={
          <span aria-hidden>
            <TaskStatusIcon status={todo.status} />
          </span>
        }
      >
        <CloseAsOptions />
      </FieldMenu>
      <FieldMenu
        label="Type"
        testId="tasks-edit-type"
        options={TYPES}
        names={TYPE_NAMES}
        value={todo.type}
        onChange={(type) => save({ type })}
      />
      <FieldMenu
        label="Priority"
        testId="tasks-edit-priority"
        options={PRIORITIES}
        names={PRIORITY_NAMES}
        value={todo.priority}
        onChange={(priority) => save({ priority })}
      />
      {todo.labels.map((label) => (
        <span key={label} className="rounded bg-muted px-1.5 py-0.5 text-xs wrap-anywhere text-muted-foreground">
          {label}
        </span>
      ))}
    </div>
  );
}
