import { fromSession } from '@qlan-ro/mainframe-client-core/api/session-link';
import type { Todo } from '@/lib/api/todos';
import { useSharedWork } from '@/features/cloud/workspace';
import type { Pair } from '@/lib/api/todos-github';
import { useProjectTasks } from './use-project-tasks';
import { useTaskIssues } from './use-task-issues';
import { useDaemonPort } from '../runtime/daemon-port-context';

/** On GitHub a task's own number names something else, so the agent gets the issue's. */
function named(todo: Todo, issue: Pair | undefined) {
  if (!issue) return { detail: `Task #${todo.number}`, heading: `Work on task #${todo.number}: ${todo.title}` };
  const detail = `GitHub issue #${issue.issueNumber}`;
  return { detail, heading: `Work on ${detail}: ${todo.title}\n${issue.issueUrl}` };
}

function ownTask(todo: Todo, amongTeamTasks: boolean, issue: Pair | undefined) {
  const { detail, heading } = named(todo, issue);
  return {
    key: `todo:${todo.id}` as const,
    id: String(todo.number),
    label: amongTeamTasks ? 'Only you' : `#${todo.number}`,
    detail,
    ...(issue && { issue: true }),
    title: todo.title,
    prompt: [heading, todo.body?.trim(), todo.source && fromSession(todo.source.title, todo.source)]
      .filter(Boolean)
      .join('\n'),
  };
}

export function useTaskOffers(projectId: string) {
  const port = useDaemonPort();
  const own = useProjectTasks(port, projectId);
  const issues = useTaskIssues(port, projectId);
  const work = useSharedWork(projectId);
  const project = work?.project;
  const open = work?.snapshot?.issues.filter((i) => i.projectId === project?.id && i.status === 'open') ?? [];
  const assigned =
    project && work
      ? open
          .filter((i) => i.assigneeId === project.membershipId)
          .map((issue) => ({
            key: `issue:${project.id}:${issue.id}` as const,
            id: issue.id,
            label: 'You',
            detail: 'Team task',
            title: issue.title,
            prompt: [issue.title, issue.description].filter(Boolean).join('\n\n'),
          }))
      : [];
  const tasks = [...assigned, ...own.tasks.map((todo) => ownTask(todo, assigned.length > 0, issues[todo.id]))].slice(
    0,
    5,
  );
  return { ...own, tasks, count: open.length + own.tasks.length };
}
