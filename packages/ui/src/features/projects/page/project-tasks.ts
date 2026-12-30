import type { CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Todo } from '@/lib/api/todos';
import { memberNameByMembership } from '../../cloud-team/cloud-errors';

export interface OpenTask {
  id: string;
  title: string;
  status: 'open' | 'in_progress';
  /** Who has it in a shared project, its number in a private one. */
  detail: string;
  at: number;
  shared: boolean;
}

interface Shared {
  project: CloudProject;
  issues: readonly CloudIssue[];
  members: readonly CloudMember[];
}

export function issueAssignee(project: CloudProject, members: readonly CloudMember[], { assigneeId }: CloudIssue) {
  if (assigneeId === project.membershipId) return 'You';
  // Before the members load, an id would read as somebody who left.
  return assigneeId && !members.length ? '' : memberNameByMembership(members, assigneeId);
}

/** A project's shared issues and this person's own tasks as one list: started ones first, then the latest changed. */
export function openTasks(todos: readonly Todo[], shared?: Shared): OpenTask[] {
  const own = todos.map((todo) => ({
    id: todo.id,
    title: todo.title,
    status: todo.status,
    detail: shared ? 'Only you' : `#${todo.number}`,
    at: Date.parse(todo.updated_at) || 0,
    shared: false,
  }));
  const issues = (shared?.issues ?? []).map((issue) => ({
    id: issue.id,
    title: issue.title,
    status: issue.status,
    detail: shared ? issueAssignee(shared.project, shared.members, issue) : '',
    at: Date.parse(issue.updatedAt),
    shared: true,
  }));
  return [...issues, ...own]
    .filter((task): task is OpenTask => task.status !== 'done')
    .sort((a, b) => Number(b.status === 'in_progress') - Number(a.status === 'in_progress') || b.at - a.at);
}
