import { ProjectIssues } from '../../cloud-team';
import type { Account } from '../../cloud/account';
import { refreshCloud, useSharedWork } from '../../cloud/workspace';
import type { SharedTask } from './use-shared-tasks';

interface Props {
  account: Account;
  task: SharedTask;
  close: () => void;
}

export function SharedTaskDialog({ account, task, close }: Props) {
  const issues = useSharedWork()?.snapshot?.issues.filter((i) => i.projectId === task.project.id) ?? [];
  return (
    <ProjectIssues
      api={account.api}
      project={task.project}
      issues={issues}
      openIssueId={task.issue.id}
      onIssueClose={close}
      onChanged={() => void refreshCloud()}
    />
  );
}
