import { StateRow } from '@/features/shared/StateRow';
import { useNow } from '@/lib/use-now';
import { formatCompactTime } from '../sessions/compact-time';
import { IssueSession } from '../tasks/shared/IssueSession';
import { useCallback, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { cloudConfigured } from '../cloud/account';
import { CloudSignIn } from '../cloud/CloudAccess';
import { refreshCloud } from '../cloud/workspace';
import { OverviewList, OverviewNote, OverviewSection } from '../projects/page/OverviewSection';
import { OverviewRow, projectLane } from '../projects/page/OverviewRow';
import { TaskStatusIcon } from '../projects/page/TaskStatusIcon';
import type { Assignment } from './assignments';

function SignedOut({ again }: { again: boolean }) {
  const [asking, setAsking] = useState(false);
  const close = useCallback(() => setAsking(false), []);
  return (
    <OverviewNote>
      <span>
        {again && 'Your sign-in ended. '}
        <Button
          variant="link"
          className="h-auto border-0 p-0 text-body"
          data-testid="home-sign-in"
          onClick={() => setAsking(true)}
        >
          {again ? 'Sign in again' : 'Sign in'}
        </Button>{' '}
        to see tasks assigned to you in shared projects.
      </span>
      {asking && <CloudSignIn close={close} />}
    </OverviewNote>
  );
}

interface Props {
  /** Set while shared work needs a sign-in: the first one, or another after it ended. */
  signIn?: 'first' | 'again';
  /** Undefined until shared work loads. */
  assignments?: readonly Assignment[];
  failed: boolean;
  onToday: ReadonlySet<string>;
  open: (task: Assignment) => void;
  add: (issueId: string) => void;
}

export function AssignedSection({ signIn, assignments, failed, onToday, open, add }: Props) {
  if (signIn && !cloudConfigured()) return null;
  return (
    <OverviewSection title="Assigned to me" testId="assigned">
      {signIn && <SignedOut again={signIn === 'again'} />}
      {failed && (
        <StateRow
          state="failed"
          message="Couldn’t load shared work"
          reason="Mainframe Cloud didn’t answer"
          onRetry={refreshCloud}
          testId="retry-cloud-sync"
        />
      )}
      {!signIn && !assignments && !failed && (
        <StateRow
          state="loading"
          message="Loading shared work…"
          onRetry={refreshCloud}
          testId="cloud-sync-loading-retry"
        />
      )}
      {assignments?.length === 0 && <OverviewNote>Nothing assigned to you in your projects.</OverviewNote>}
      <OverviewList
        label="Assigned to me"
        testId="assigned"
        items={[...(assignments ?? [])].sort(
          (a, b) =>
            Number(b.issue.status === 'in_progress') - Number(a.issue.status === 'in_progress') ||
            Date.parse(b.issue.updatedAt) - Date.parse(a.issue.updatedAt),
        )}
      >
        {(task) => (
          <AssignedRow
            key={task.issue.id}
            task={task}
            added={onToday.has(task.issue.id)}
            open={() => open(task)}
            add={() => add(task.issue.id)}
          />
        )}
      </OverviewList>
    </OverviewSection>
  );
}

function AssignedRow({
  task,
  added,
  open,
  add,
}: {
  task: Assignment;
  added: boolean;
  open: () => void;
  add: () => void;
}) {
  const { issue, project } = task;
  const now = useNow();
  const testId = `my-work-assignment-${issue.id}`;
  return (
    <OverviewRow
      testId={testId}
      icon={<TaskStatusIcon status={issue.status} />}
      title={issue.title}
      lanes={[
        ...(added ? [{ id: 'today', text: 'On Today', className: '' }] : []),
        { id: 'updated', text: formatCompactTime(Date.parse(issue.updatedAt), now), className: 'w-10' },
        projectLane(project.name),
      ]}
      onOpen={open}
      actions={
        <>
          <IssueSession {...task} />
          {!added && (
            <Hint label="Add to Today">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Add ${issue.title} to Today`}
                data-testid={`${testId}-add`}
                onClick={add}
              >
                <CalendarPlus />
              </Button>
            </Hint>
          )}
        </>
      }
    />
  );
}
