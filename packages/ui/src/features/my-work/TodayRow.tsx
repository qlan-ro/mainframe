import { useId, useState } from 'react';
import { PencilIcon, XIcon } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import { OverviewRow, projectLane } from '../projects/page/OverviewRow';
import type { Assignment } from './assignments';
import type { TodayItem } from './my-work-storage';
import { PersonalItemForm } from './PersonalItemForm';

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
      <Button variant="ghost" size="icon-xs" aria-label={label} data-testid={testId} onClick={onClick}>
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
  /** Shared work hasn't answered yet, so a missing task may still turn up. */
  waiting: boolean;
  openTask: (task: Assignment) => void;
  update: (next: TodayItem) => void;
  remove: () => void;
}

function textOf({ item, projects, task, waiting }: Pick<Props, 'item' | 'projects' | 'task' | 'waiting'>) {
  if (item.kind === 'assignment') {
    const missing = waiting ? 'Loading…' : 'Task unavailable';
    return { title: task?.issue.title ?? missing, project: task?.project.name };
  }
  return { title: item.title, project: projects.find((p) => p.id === item.projectId)?.name };
}

export function TodayRow({ item, projects, task, waiting, openTask, update, remove }: Props) {
  const checkbox = useId();
  const [editing, setEditing] = useState(false);
  const testId = `my-work-today-${item.id}`;
  const { title, project = '' } = textOf({ item, projects, task, waiting });
  if (editing && item.kind === 'personal')
    return (
      <li data-testid={testId}>
        <PersonalItemForm
          item={item}
          projects={projects}
          cancel={() => setEditing(false)}
          save={(next) => {
            update(next);
            setEditing(false);
          }}
        />
      </li>
    );
  return (
    <OverviewRow
      testId={testId}
      icon={
        <Checkbox
          id={checkbox}
          checked={item.done}
          aria-label={`Complete ${title}`}
          data-testid={`${testId}-complete`}
          className="relative z-2"
          onCheckedChange={(done) => update({ ...item, done: done === true })}
        />
      }
      title={title}
      titleClassName={cn(
        (item.done || (item.kind === 'assignment' && !task)) && 'text-muted-foreground',
        item.done && 'line-through',
      )}
      lanes={[projectLane(project)]}
      labelFor={task ? undefined : checkbox}
      onOpen={task && (() => openTask(task))}
      actions={
        <>
          {item.kind === 'personal' && (
            <RowAction
              hint="Edit"
              label={`Edit ${title}`}
              testId={`${testId}-edit`}
              icon={PencilIcon}
              onClick={() => setEditing(true)}
            />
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
