import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { mfToast } from '@/lib/toast';
import { PersonalSession } from '../tasks/PersonalSession';
import { selectProjectTodos, useTodosStore } from '../tasks/use-todos-store';
import { useTasksModal } from '../tasks/use-tasks-modal';
import { useId, useState } from 'react';
import { TaskSession } from '../tasks/TaskSession';
import { IssueSession } from '../tasks/shared/IssueSession';
import { XIcon } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import { OverviewRow, projectLane } from '../projects/page/OverviewRow';
import type { Assignment } from './assignments';
import type { TodayItem } from './my-work-storage';
import { PersonalItemEdit } from './PersonalItemEdit';

interface RowActionProps {
  hint: string;
  /** Says which row it acts on, since every row has the same buttons. */
  label: string;
  testId: string;
  onClick: () => void;
  icon: typeof XIcon;
}

function RowAction({ hint, label, testId, onClick, icon: Icon }: RowActionProps) {
  return (
    <Hint label={hint}>
      <Button
        className="invisible first:visible group-hover/row:visible group-focus-within/row:visible [@media(hover:none)]:visible"
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        data-testid={testId}
        onClick={onClick}
      >
        <Icon />
      </Button>
    </Hint>
  );
}

interface Props {
  item: TodayItem;
  projects: Project[];
  /** The shared task an item stands for. */
  task?: Assignment;
  /** Marks the shared task done or open for everyone. Absent while that can't be sent. */
  tick?: (done: boolean) => void;
  /** Stands in for the title of a shared task this person can't see now. */
  missingTask: string;
  openTask: (task: Assignment) => void;
  update: (next: TodayItem) => void;
  remove: () => void;
}

function textOf({ item, projects, task, missingTask }: Pick<Props, 'item' | 'projects' | 'task' | 'missingTask'>) {
  if (item.kind === 'assignment') return { title: task?.issue.title ?? missingTask, project: task?.project.name };
  return { title: item.title, project: projects.find((p) => p.id === item.projectId)?.name };
}

export function TodayRow({ item, projects, task, tick, missingTask, openTask, update, remove }: Props) {
  const own = useTodosStore(selectProjectTodos(item.kind === 'personal' ? item.projectId : null));
  const todo = item.kind === 'personal' && item.todoId ? own.todos.find((t) => t.id === item.todoId) : undefined;
  const linked = item.kind === 'personal' && !!item.todoId;
  const port = useKnownDaemonPort();
  const [busy, setBusy] = useState(false);
  async function complete(done: boolean) {
    if (task) return tick?.(done);
    if (!linked) return update({ ...item, done });
    if (port === null || !todo || busy) return;
    setBusy(true);
    try {
      await useTodosStore.getState().move(port, todo.id, done ? 'done' : 'open', todo.project_id);
    } catch {
      mfToast.error('Couldn’t update the task. Try again.');
    } finally {
      setBusy(false);
    }
  }
  const checkbox = useId();
  const [editing, setEditing] = useState(false);
  const [edited, setEdited] = useState(false);
  const testId = `my-work-today-${item.id}`;
  const { title, project = '' } = textOf({ item, projects, task, missingTask });
  function closeForm() {
    setEditing(false);
    setEdited(true);
  }
  const locked = task ? !tick : item.kind === 'assignment' || busy || (linked && (!todo || port === null));
  const box = (
    <Checkbox
      disabled={locked}
      id={checkbox}
      autoFocus={edited}
      checked={item.done}
      aria-label={`Complete ${title}`}
      data-testid={`${testId}-complete`}
      className="relative z-2"
      onCheckedChange={(done) => void complete(done === true)}
    />
  );
  if (editing && item.kind === 'personal')
    return (
      <li data-testid={testId}>
        <PersonalItemEdit
          item={item}
          checkbox={box}
          projects={projects}
          cancel={closeForm}
          save={(next) => {
            update(next);
            closeForm();
          }}
        />
      </li>
    );
  return (
    <OverviewRow
      testId={testId}
      icon={box}
      title={todo?.title ?? title}
      titleClassName={cn(
        (item.done || (item.kind === 'assignment' && !task)) && 'text-muted-foreground',
        item.done && 'line-through',
      )}
      lanes={[
        ...(task?.issue.status === 'done' ? [{ id: 'team', text: 'Done for the team', className: '' }] : []),
        projectLane(project),
      ]}
      onOpen={
        todo
          ? () => useTasksModal.getState().openEdit({ projectId: todo.project_id, todoId: todo.id })
          : task
            ? () => openTask(task)
            : item.kind === 'personal' && !linked
              ? () => setEditing(true)
              : undefined
      }
      actions={
        <>
          {task && <IssueSession {...task} />}
          {todo ? (
            <PersonalSession todo={todo} />
          ) : (
            item.kind === 'personal' &&
            !linked &&
            item.projectId &&
            project && <TaskSession id={`today:${item.id}`} projectId={item.projectId} text={title} />
          )}
          <RowAction
            hint="Remove from Today"
            label={`Remove ${title} from Today`}
            testId={`${testId}-remove`}
            icon={XIcon}
            onClick={remove}
          />
        </>
      }
    />
  );
}
