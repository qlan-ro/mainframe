import { StateRow } from '@/features/shared/StateRow';
import { projectTodosKey, useTodosStore } from '../tasks/use-todos-store';
import { useRef, useState } from 'react';
import { OverviewList, OverviewSection } from '../projects/page/OverviewSection';
import { useProjects } from '../sessions/use-projects';
import type { Assignment } from './assignments';
import type { TodayItem } from './my-work-storage';
import { PersonalItemForm } from './PersonalItemForm';
import { TodayRow } from './TodayRow';
import type { useToday } from './use-today';
import { useTeamTicks } from './use-team-ticks';

interface Props {
  today: ReturnType<typeof useToday>;
  /** The shared task behind an item, while this person can open it. */
  taskOf: (id: string) => Assignment | undefined;
  /** What to say for a shared task that can't be shown. */
  missingTask: string;
  openTask: (task: Assignment) => void;
}

const sameItem = (a: TodayItem, b: TodayItem) => a.kind === b.kind && a.id === b.id;

export function TodaySection({ today, taskOf, missingTask, openTask }: Props) {
  const { items, failed, save } = today;
  const { projects } = useProjects();
  const team = useTeamTicks();
  const [added, setAdded] = useState<string>();
  const addField = useRef<HTMLInputElement>(null);
  const entries = useTodosStore((s) => s.entries);
  const current = items.map((item) => {
    if (item.kind === 'assignment') return { ...item, done: taskOf(item.id)?.issue.status === 'done' };
    if (!item.todoId || !item.projectId) return item;
    const todo = entries[projectTodosKey(item.projectId)]?.todos.find((t) => t.id === item.todoId);
    return todo ? { ...item, title: todo.title, done: todo.status === 'done' } : item;
  });
  const unsaved = items.flatMap(({ id, kind }) => {
    const task = kind === 'assignment' && taskOf(id);
    const failed = team.ticks[id];
    if (!task || failed?.reason === undefined || failed.done === (task.issue.status === 'done')) return [];
    return [{ task, done: failed.done, reason: failed.reason }];
  });
  const open = current.filter((item) => !item.done);
  return (
    <OverviewSection title="Today" testId="today" detail={open.length > 0 ? `${open.length} open` : undefined}>
      {failed && (
        <StateRow
          state="failed"
          message="Couldn’t save Today"
          reason="this device has no room left or blocks it"
          onRetry={() => save(items)}
          testId="my-work-retry"
        />
      )}
      {unsaved.map(({ task, done, reason }) => (
        <StateRow
          key={task.issue.id}
          state="failed"
          message={done ? `Couldn’t mark “${task.issue.title}” done` : `Couldn’t open “${task.issue.title}” again`}
          reason={reason}
          onRetry={() => team.tick(task, done)}
          testId={`my-work-today-${task.issue.id}-retry`}
        />
      ))}
      <OverviewList
        label="Today"
        testId="today"
        items={[...open, ...current.filter((item) => item.done)]}
        unfoldOn={added}
      >
        {(item) => {
          const task = item.kind === 'assignment' ? taskOf(item.id) : undefined;
          const ready = task && team.ready && !team.ticks[item.id]?.busy;
          return (
            <TodayRow
              key={`${item.kind}:${item.id}`}
              item={item}
              projects={projects}
              task={task}
              tick={ready ? (done) => void team.tick(task, done) : undefined}
              missingTask={missingTask}
              openTask={openTask}
              update={(next) => save(items.map((entry) => (sameItem(entry, item) ? next : entry)))}
              remove={() => {
                save(items.filter((entry) => !sameItem(entry, item)));
                addField.current?.focus();
              }}
            />
          );
        }}
      </OverviewList>
      <PersonalItemForm
        items={items}
        pick={(item) => {
          save([...items, item]);
          setAdded(item.id);
        }}
        titleRef={addField}
        projects={projects}
        save={(item) => {
          save([...items, item]);
          setAdded(item.id);
        }}
      />
    </OverviewSection>
  );
}
