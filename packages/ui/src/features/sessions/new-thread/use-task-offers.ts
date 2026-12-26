import type { Todo } from '@/lib/api/todos';
import { useSharedWork } from '@/features/cloud/workspace';
import { useProjectTasks } from './use-project-tasks';
import { useDaemonPort } from '../runtime/daemon-port-context';

function ownTask(todo: Todo, amongTeamTasks: boolean) {
  return {
    key: `todo:${todo.id}` as const,
    id: String(todo.number),
    label: amongTeamTasks ? 'Only you' : `#${todo.number}`,
    detail: `Task #${todo.number}`,
    title: todo.title,
    prompt: [`Work on task #${todo.number}: ${todo.title}`, todo.body?.trim()].filter(Boolean).join('\n'),
  };
}

export function useTaskOffers(projectId: string) {
  const own = useProjectTasks(useDaemonPort(), projectId);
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
  const tasks = [...assigned, ...own.tasks.map((todo) => ownTask(todo, assigned.length > 0))].slice(0, 5);
  return { ...own, tasks, count: open.length + own.tasks.length };
}
