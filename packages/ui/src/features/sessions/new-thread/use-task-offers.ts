import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { moveTodo, type Todo } from '@/lib/api/todos';
import { projectTodosKey, useTodosStore } from '@/features/tasks/use-todos-store';
import { refreshCloud, useSharedWork } from '@/features/cloud/workspace';
import { useProjectTasks } from './use-project-tasks';
import { useDaemonPort } from '../runtime/daemon-port-context';

function ownTask(todo: Todo, projectId: string) {
  const daemonId = getActiveDaemon().id;
  return {
    key: `todo:${todo.id}` as const,
    id: String(todo.number),
    label: `#${todo.number}`,
    title: todo.title,
    prompt: [`Work on task #${todo.number}: ${todo.title}`, todo.body?.trim()].filter(Boolean).join('\n'),
    async accepted(port: number) {
      const store = useTodosStore.getState();
      const latest = store.entries[projectTodosKey(projectId, daemonId)]?.todos.find((row) => row.id === todo.id);
      if (latest && latest.status !== 'open') return;
      await moveTodo(port, todo.id, 'in_progress');
      if (getActiveDaemon().id === daemonId) await store.load(port, projectId);
    },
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
            label: 'Assigned to you',
            title: issue.title,
            prompt: [issue.title, issue.description].filter(Boolean).join('\n\n'),
            async accepted() {
              await work.account.api.updateIssue(project.id, issue.id, {
                revision: issue.revision,
                status: 'in_progress',
              });
              await refreshCloud();
            },
          }))
      : [];
  const tasks = [...assigned, ...own.tasks.map((todo) => ownTask(todo, projectId))].slice(0, 5);
  return { ...own, tasks, count: open.length + own.tasks.length };
}
