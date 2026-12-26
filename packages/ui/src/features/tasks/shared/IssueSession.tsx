import { boundProject, useSharedWork } from '../../cloud/workspace';
import type { Assignment } from '../../my-work/assignments';
import { TaskSession } from '../TaskSession';

export function IssueSession({ project, issue, close }: Assignment & { close?: () => void }) {
  const account = useSharedWork()?.account;
  const projectId = account && boundProject(account, project);
  if (!projectId || !account) return null;
  return (
    <TaskSession
      allowStart={issue.status !== 'done' && (!issue.assigneeId || issue.assigneeId === project.membershipId)}
      id={`issue:${project.id}:${issue.id}`}
      projectId={projectId}
      detail={!!close}
      close={close}
      text={[issue.title, issue.description].filter(Boolean).join('\n\n')}
    />
  );
}
