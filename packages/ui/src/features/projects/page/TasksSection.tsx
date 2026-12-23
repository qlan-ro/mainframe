import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import {
  OverviewError,
  OverviewLoading,
  OverviewNote,
  OverviewSection,
  SectionLink,
  FIRST_ROWS,
} from './OverviewSection';
import { OverviewRow } from './OverviewRow';
import type { OpenTask } from './project-tasks';
import { TaskStatusIcon } from './TaskStatusIcon';

interface Props {
  tasks: readonly OpenTask[];
  loading: boolean;
  failed: boolean;
  retry: () => void;
  open: (task: OpenTask) => void;
  create: () => void;
  openAll: () => void;
}

/** The first open tasks of a project. The rest are on the Tasks page, so this list doesn't unfold. */
export function TasksSection({ tasks, loading, failed, retry, open, create, openAll }: Props) {
  const action = (
    <>
      {tasks.length > 0 && (
        <SectionLink testId="project-tasks-all" onClick={openAll}>
          All {tasks.length} open
        </SectionLink>
      )}
      <Hint label="New task">
        <Button aria-label="New task" data-testid="project-task-new" variant="ghost" size="icon-xs" onClick={create}>
          <Plus />
        </Button>
      </Hint>
    </>
  );
  return (
    <OverviewSection title="Tasks" testId="project-tasks" action={action}>
      {failed && (
        <OverviewError testId="project-task-retry" retry={retry}>
          Couldn’t load every task.
        </OverviewError>
      )}
      {loading && !tasks.length && <OverviewLoading label="Loading tasks" />}
      {!loading && !failed && !tasks.length && <OverviewNote>No open tasks.</OverviewNote>}
      {tasks.length > 0 && (
        <ul aria-label="Tasks">
          {tasks.slice(0, FIRST_ROWS).map((task) => (
            <OverviewRow
              key={task.id}
              testId={`project-task-${task.id}`}
              icon={<TaskStatusIcon status={task.status} />}
              title={task.title}
              lanes={[{ id: 'detail', text: task.detail, className: 'max-w-60' }]}
              onOpen={() => open(task)}
            />
          ))}
        </ul>
      )}
    </OverviewSection>
  );
}
