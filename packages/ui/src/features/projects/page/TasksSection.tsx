import { StateRow } from '@/features/shared/StateRow';
import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { OverviewSection, SectionLink, FIRST_ROWS } from './OverviewSection';
import { OverviewRow } from './OverviewRow';
import type { OpenTask } from './project-tasks';
import { TaskStatusIcon } from './TaskStatusIcon';

interface Props {
  tasks: readonly OpenTask[];
  actionFor: (task: OpenTask) => ReactNode;
  working?: boolean;
  children?: ReactNode;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  open: (task: OpenTask) => void;
  create: () => void;
  openAll: () => void;
}

export function TasksSection({
  tasks,
  actionFor,
  working,
  children,
  loading,
  failed,
  retry,
  open,
  create,
  openAll,
}: Props) {
  const [all, setAll] = useState(false);
  const more = tasks.length > FIRST_ROWS && (
    <SectionLink testId="project-working-all" onClick={() => setAll(!all)}>
      {all ? 'Show fewer' : 'All ' + tasks.length + ' in progress'}
    </SectionLink>
  );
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
    <OverviewSection
      title={working ? 'Working now' : 'Up next'}
      testId={working ? 'project-working' : 'project-tasks'}
      action={working ? more : action}
    >
      {children}
      {failed && (
        <StateRow
          state="failed"
          message="Couldn’t load every task"
          reason="no answer"
          onRetry={retry}
          testId="project-task-retry"
        />
      )}
      {loading && !tasks.length && (
        <StateRow state="loading" message="Loading tasks…" onRetry={retry} testId="project-task-loading-retry" />
      )}
      {tasks.length > 0 && (
        <ul aria-label={working ? 'Tasks in progress' : 'Open tasks'}>
          {(working && all ? tasks : tasks.slice(0, FIRST_ROWS)).map((task) => (
            <OverviewRow
              key={task.id}
              testId={`project-task-${task.id}`}
              icon={<TaskStatusIcon status={task.status} />}
              title={task.title}
              lanes={[{ id: 'detail', text: task.detail, className: 'max-w-60' }]}
              actions={actionFor(task)}
              onOpen={() => open(task)}
            />
          ))}
        </ul>
      )}
    </OverviewSection>
  );
}
