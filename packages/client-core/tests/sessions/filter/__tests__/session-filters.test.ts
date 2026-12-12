import { expect, it } from 'vitest';
import type { SyntheticTag } from '@qlan-ro/mainframe-types';
import {
  applySessionFilters,
  type StatusFilter,
} from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import { hasSynthetic, tagsInUse } from '@qlan-ro/mainframe-client-core/sessions/filter/tags-in-use';
import { item } from '../../view-model/__tests__/fork-lineage-fixtures';

const PR = { url: 'u', owner: 'o', repo: 'r', number: 1, source: 'created' as const };
const a1 = item('a1', { projectId: 'a', tags: ['urgent', 'bug'], displayStatus: 'working' });
const a2 = item('a2', {
  projectId: 'a',
  tags: ['bug'],
  worktreePath: '/wt',
  displayStatus: 'waiting',
  hasPending: true,
});
// A running chat whose delegated task waits is the user's to answer, so it needs you and is not running.
const b1 = item('b1', {
  projectId: 'b',
  tags: ['perf'],
  detectedPrs: [PR],
  displayStatus: 'working',
  delegatedWaiting: true,
});
const c1 = item('c1', { projectId: 'c', tags: ['ops'] });
const none = item('none', { projectId: 'mainframe-no-project', noProject: true, tags: ['notes'] });
const ALL = [a1, a2, b1, c1, none];

interface Filter {
  projects?: string[];
  status?: StatusFilter;
  tags?: string[];
  synthetic?: SyntheticTag[];
}
it.each<[Filter, string[]]>([
  [{}, ['a1', 'a2', 'b1', 'c1', 'none']],
  // A project scope keeps the chats of no project (todo #572).
  [{ projects: ['a'] }, ['a1', 'a2', 'none']],
  [{ projects: ['a', 'b'] }, ['a1', 'a2', 'b1', 'none']],
  [{ projects: ['unknown'] }, ['none']],
  [{ tags: ['bug'] }, ['a1', 'a2']],
  [{ tags: ['bug', 'urgent'] }, ['a1']],
  [{ synthetic: ['has-pr'] }, ['b1']],
  [{ synthetic: ['has-worktree'] }, ['a2']],
  [{ status: 'running' }, ['a1']],
  [{ status: 'needs-you' }, ['a2', 'b1']],
  [{ projects: ['a'], tags: ['urgent'] }, ['a1']],
  [{ projects: ['a'], tags: ['perf'] }, []],
  [{ projects: ['a', 'b'], tags: ['perf'] }, ['b1']],
  [{ tags: ['bug'], synthetic: ['has-worktree'] }, ['a2']],
])('%j keeps %j', ({ projects, status = 'all', tags, synthetic }, expected) => {
  const kept = applySessionFilters(ALL, {
    filterProjectIds: new Set(projects),
    statusFilter: status,
    selectedTags: new Set(tags),
    selectedSynthetic: new Set(synthetic),
  });
  expect(kept.map(({ id }) => id)).toEqual(expected);
});

it.each([
  [[], ['bug', 'notes', 'ops', 'perf', 'urgent']],
  [['a'], ['bug', 'notes', 'urgent']],
  [
    ['a', 'c'],
    ['bug', 'notes', 'ops', 'urgent'],
  ],
  [['unknown'], ['notes']],
])('offers the tags in scope %j once each, sorted: %j', (projects, expected) => {
  expect(tagsInUse(ALL, new Set(projects))).toEqual(expected);
});

it('offers a synthetic tag only when some session has it', () => {
  expect(hasSynthetic([a1, b1], 'has-pr')).toBe(true);
  expect(hasSynthetic([a1, a2], 'has-pr')).toBe(false);
  expect(hasSynthetic([a1, a2], 'has-worktree')).toBe(true);
  expect(hasSynthetic([a1, b1], 'has-worktree')).toBe(false);
});
