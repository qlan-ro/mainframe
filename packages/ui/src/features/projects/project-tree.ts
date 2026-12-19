import type { Project } from '@qlan-ro/mainframe-types';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import type { SessionGroupResult } from '../sessions/view-model/group-sessions';
import { sessionStatus } from '../sessions/view-model/session-status';

export type ProjectFilter = 'all' | 'running' | 'needs-you' | 'status';
export interface ProjectView {
  collapsed?: boolean;
  filter?: ProjectFilter;
}

type Session = { key: string; kind: 'session'; item: SessionItem; depth: 0 | 1 | 2; project?: Project };
type TreeRow =
  | Session
  | { key: string; kind: 'project'; project: Project; empty: boolean }
  | { key: string; kind: 'heading'; label: string };
const sections = [
  ['needs-you', 'Needs you'],
  ['running', 'Running'],
  ['idle', 'Other'],
] as const;

function append(rows: TreeRow[], project: Project, children: Session[], view?: ProjectView) {
  const filter = view?.filter ?? 'all';
  const visible =
    filter === 'all' || filter === 'status'
      ? children
      : children.filter((row) => sessionStatus(row.item.custom) === filter);
  rows.push({ key: 'project:' + project.id, kind: 'project', project, empty: visible.length === 0 });
  if (view?.collapsed) return;
  if (filter !== 'status') {
    rows.push(...visible);
    return;
  }
  for (const [status, label] of sections) {
    const members = visible.filter((row) => sessionStatus(row.item.custom) === status);
    if (members.length) rows.push({ kind: 'heading', key: project.id + ':' + status, label }, ...members);
  }
}

export function projectTree(
  projects: readonly Project[],
  groups: readonly SessionGroupResult[],
  scope: ReadonlySet<string>,
  views: ReadonlyMap<string, ProjectView>,
  direct: ReadonlySet<string>,
): TreeRow[] {
  const known = new Map(projects.map((project) => [project.id, project]));
  const grouped = new Map<string, Session[]>();
  const loose: Session[] = [];
  for (const group of groups) {
    for (const item of group.items) {
      if (direct.has(item.remoteId ?? item.id)) continue;
      const project = item.custom.noProject ? undefined : known.get(item.custom.projectId);
      const row: Session = {
        kind: 'session',
        key: 'session:' + item.id,
        depth: group.depths[item.id] ?? 0,
        item,
        project,
      };
      if (!project) {
        loose.push(row);
        continue;
      }
      const children = grouped.get(project.id) ?? [];
      children.push(row);
      grouped.set(project.id, children);
    }
  }
  const rows: TreeRow[] = [];
  for (const project of projects) {
    if (!scope.size || scope.has(project.id))
      append(rows, project, grouped.get(project.id) ?? [], views.get(project.id));
  }
  rows.push(...loose);
  return rows;
}
