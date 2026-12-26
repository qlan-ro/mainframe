import type { GroupBy } from '@/store/session-filters';
import { statuses } from '../sessions/filter/sidebar-filters';
import { isPinned, timeOf, type ProjectGroup, type ChatRow } from './project-tree';

export type Line = { group: ProjectGroup; key: string; row?: ChatRow; blank?: boolean };
export interface Section {
  id: string;
  lines: Line[];
  project?: ProjectGroup;
}

function projectSection(group: ProjectGroup): Section {
  const lines: Line[] = group.rows.map((row) => ({ group, key: row.key, row }));
  if (!lines.length && !group.folded) lines.push({ group, key: 'empty:' + group.id });
  return { id: group.id, lines, project: group };
}

function dayLabels(today: number) {
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  return [
    { label: 'Today', start: today },
    { label: 'Yesterday', start: yesterday.getTime() },
    { label: 'Earlier', start: -Infinity },
  ];
}

export function sessionSections(tree: ProjectGroup[], mode: GroupBy, today: number): Section[] {
  if (mode === 'project') {
    const sections = tree.map(projectSection);
    const last = sections[sections.length - 1];
    // Virtuoso needs one line to keep focus stable when all the projects are folded.
    if (last?.project && sections.every((s) => !s.lines.length))
      last.lines.push({ group: last.project, key: 'blank', blank: true });
    return sections;
  }
  const days = dayLabels(today);
  const states = [...statuses, { id: 'idle', label: 'Idle' }];
  const sections = (mode === 'day' ? days : states).map(({ label }) => ({ id: label, lines: [] as Line[] }));
  for (const group of tree) {
    for (const row of group.rows) {
      const index =
        mode === 'day'
          ? days.findIndex((day) => timeOf(row) >= day.start)
          : states.findIndex((s) => s.id === row.state);
      const flat = row.kind === 'session' && row.depth ? { ...row, depth: 0 as const } : row;
      sections[index]!.lines.push({ group, key: row.key, row: flat });
    }
  }
  for (const section of sections)
    section.lines.sort(
      (a, b) => Number(isPinned(b.row!)) - Number(isPinned(a.row!)) || timeOf(b.row!) - timeOf(a.row!),
    );
  return sections.filter((s) => s.lines.length);
}
