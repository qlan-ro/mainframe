import { expect, it } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { projectTree } from '../project-tree';

function session(id: string, projectId: string, flags: Record<string, unknown> = {}) {
  return { id, remoteId: id, custom: { projectId, ...flags } } as SessionItem;
}
const projects = ['a', 'b'].map((id) => ({ id, name: 'Site' }) as Project);
const groups: Parameters<typeof projectTree>[1] = [
  { label: 'Pinned', items: [session('a1', 'a'), session('b1', 'b')], depths: {} },
  {
    label: 'Today',
    items: [session('home', 'a'), session('child', 'a', { hasPending: true })],
    depths: { child: 1 as const },
  },
  { label: 'No project', items: [session('loose', 'scratch', { noProject: true })], depths: {} },
];
const direct = new Set(['home']);
it('keeps forks, merges date groups and avoids duplicating the Home chat under Sessions', () => {
  const rows = projectTree(projects, groups, new Set(), new Map(), direct);
  expect(rows.map((r) => r.key)).toEqual([
    'project:a',
    'session:a1',
    'session:child',
    'project:b',
    'session:b1',
    'session:loose',
  ]);
  expect(rows[2]).toMatchObject({ depth: 1, project: { id: 'a' } });
});
it('keeps independent filters on identically named projects, leaving loose sessions reachable by title', () => {
  const rows = projectTree(
    projects,
    groups,
    new Set(),
    new Map([
      ['a', { filter: 'needs-you' as const }],
      ['b', { collapsed: true }],
    ]),
    direct,
  );
  expect(rows.map((r) => r.key)).toEqual(['project:a', 'session:child', 'project:b', 'session:loose']);
});
