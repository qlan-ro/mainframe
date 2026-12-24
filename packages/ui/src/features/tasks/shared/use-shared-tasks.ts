import type { CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { TodoStatus } from '@/lib/api/todos';
import { mfToast } from '@/lib/toast';
import { formatCloudError } from '../../cloud-team/cloud-errors';
import type { Account } from '../../cloud/account';
import { boundProject, refreshCloud, useSharedWork } from '../../cloud/workspace';
import { issueAssignee } from '../../projects/page/project-tasks';
import { useSharedLibraries } from '../../projects/page/shared-library';
import { hasActiveFilters, inProjects, matchesSearch, type TodoFilters } from '../todos-filters';

/** A shared project's issue, as the Tasks page lists it. */
export interface SharedTask {
  issue: CloudIssue;
  project: CloudProject;
  /** See `pageProjectId`. */
  projectId: string;
  assignee: string;
}

/** A shared project's id on the Tasks page: the local one once this worker has a page for it. */
export const pageProjectId = (account: Account, project: CloudProject) => boundProject(account, project) ?? project.id;

export function useSharedTasks() {
  const work = useSharedWork();
  const { libraries } = useSharedLibraries();
  const account = work?.account;
  const snapshot = work?.snapshot;
  const projects = snapshot?.projects ?? [];
  const tasks = projects.flatMap((project): SharedTask[] => {
    if (!account) return [];
    const members = libraries.find((l) => l.project.id === project.id)?.members ?? [];
    const projectId = pageProjectId(account, project);
    return (snapshot?.issues ?? [])
      .filter((issue) => issue.projectId === project.id)
      .map((issue) => ({ issue, project, projectId, assignee: issueAssignee(project, members, issue) }));
  });

  async function move({ issue }: SharedTask, status: TodoStatus) {
    if (!account || issue.status === status) return;
    try {
      await account.api.updateIssue(issue.projectId, issue.id, { status, revision: issue.revision });
    } catch (error) {
      if (!account.signal.aborted)
        mfToast.error('Couldn’t move the task', { description: formatCloudError(error, 'Try again.') });
    }
    await refreshCloud();
  }
  return { account, tasks, failed: !!work?.failed, move };
}

/** Shared tasks have no type, priority or label, so a filter on one of those leaves them out. */
export function filterShared(tasks: readonly SharedTask[], filters: TodoFilters) {
  if (hasActiveFilters({ ...filters, projects: [], search: '' })) return [];
  return tasks
    .filter((task) => inProjects(task.projectId, filters) && matchesSearch(task.issue.title, filters))
    .sort((a, b) => b.issue.updatedAt.localeCompare(a.issue.updatedAt));
}
