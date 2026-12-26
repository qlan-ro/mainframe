import { boundProject, refreshCloud, useSharedWork } from '../../cloud/workspace';
import type { Assignment } from '../../my-work/assignments';
import { TaskSession } from '../TaskSession';

export function IssueSession({ project, issue, close }: Assignment & { close?: () => void }) {
  const account = useSharedWork()?.account;
  const projectId = account && boundProject(account, project);
  if (!projectId || !account) return null;
  async function started() {
    close?.();
    if (issue.status !== 'done' && (issue.status === 'open' || !issue.assigneeId)) {
      await account?.api.updateIssue(project.id, issue.id, {
        revision: issue.revision,
        status: 'in_progress',
        ...(!issue.assigneeId && { assigneeId: project.membershipId }),
      });
      await refreshCloud();
    }
  }
  return (
    <TaskSession
      id={`issue:${project.membershipId}:${issue.id}`}
      projectId={projectId}
      detail={!!close}
      close={close}
      text={[issue.title, issue.description].filter(Boolean).join('\n\n')}
      started={started}
    />
  );
}
