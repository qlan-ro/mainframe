import { expect, it } from 'vitest';
import {
  archivedRowProjectName,
  filterArchivedSessions,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/archived-sessions';
import { item } from './fork-lineage-fixtures';

const archived = (id: string, projectId: string, updatedAt: number, noProject = false) =>
  item(id, { status: 'archived', projectId, updatedAt, noProject });
const noProject = archived('none', 'mainframe-no-project', 200, true);

it.each([
  [[], ['b', 'a-new', 'none', 'a-old']],
  [['a'], ['a-new', 'a-old']],
  [
    ['a', 'b'],
    ['b', 'a-new', 'a-old'],
  ],
  [['empty'], []],
])('lists the archived sessions of scope %j, newest first: %j', (scope, expected) => {
  const items = [
    archived('a-old', 'a', 100),
    archived('b', 'b', 900),
    item('live', { projectId: 'a', updatedAt: 950 }),
    archived('a-new', 'a', 300),
    noProject,
    item('live-only', { projectId: 'empty' }),
  ];
  expect(filterArchivedSessions(items, new Set(scope)).map(({ id }) => id)).toEqual(expected);
});

it('names a row’s project, with fallbacks for no project and a removed one', () => {
  const names = new Map([
    ['a', 'Alpha'],
    ['mainframe-no-project', 'Should never be read'],
  ]);
  expect(archivedRowProjectName(archived('x', 'a', 1), names)).toBe('Alpha');
  expect(archivedRowProjectName(noProject, names)).toBe('No project');
  expect(archivedRowProjectName(archived('x', 'removed', 1), names)).toBe('Unknown project');
});
