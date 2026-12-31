import type { GroupBy } from '@/store/session-filters';
import { statuses } from '../sessions/filter/sidebar-filters';
import { isPinned, timeOf, type ProjectGroup, type ChatRow, type PlaceOf } from './project-tree';

/** How a fork joins its parent. */
export interface ForkLine {
  /** Right under its parent. */
  first: boolean;
  /** Another fork of the same parent follows. */
  more: boolean;
  /** Its parent is a fork too, and that one has more after it. */
  outer: boolean;
}
export interface Line {
  group: ProjectGroup;
  key: string;
  row?: ChatRow;
  fork?: ForkLine;
  /** The faces of the project's bots. */
  bots?: boolean;
  blank?: boolean;
}
export interface Section {
  id: string;
  lines: Line[];
  project?: ProjectGroup;
}

function projectSection(group: ProjectGroup): Section {
  const lines = group.rows.map((row, i): Line => ({ group, key: row.key, row, fork: forkLine(group.rows, i) }));
  // A line of its own, so it scrolls away under the project's name.
  if (group.bots.length) lines.unshift({ group, key: 'bots:' + group.id, bots: true });
  return { id: group.id, lines, project: group };
}

const depthOf = (row?: ChatRow) => (row?.kind === 'session' ? row.depth : 0);

function forkLine(rows: readonly ChatRow[], at: number): ForkLine | undefined {
  const depth = depthOf(rows[at]);
  if (!depth) return undefined;
  const follows = (level: number) => depthOf(rows.slice(at + 1).find((row) => depthOf(row) <= level)) === level;
  return { first: depthOf(rows[at - 1]) < depth, more: follows(depth), outer: depth > 1 && follows(1) };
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

export function sessionSections(
  tree: ProjectGroup[],
  mode: GroupBy,
  today: number,
  placeOf: PlaceOf = timeOf,
): Section[] {
  if (mode === 'project') {
    const sections = tree.map(projectSection);
    const last = sections[sections.length - 1];
    // Virtuoso needs one line to keep focus stable when no project lists a session.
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
      (a, b) => Number(isPinned(b.row!)) - Number(isPinned(a.row!)) || placeOf(b.row!) - placeOf(a.row!),
    );
  return sections.filter((s) => s.lines.length);
}
