import { describe, it, expect } from 'vitest';
import { arrangeSessions } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
import {
  NOW,
  TODAY_0900,
  TODAY_1100,
  YESTERDAY_1000,
  EARLIER_MON,
  item,
  labels,
  idsOf,
} from './group-sessions-fixtures';

describe("arrangeSessions mode 'project'", () => {
  const PROJECTS = [
    { id: 'proj-b', name: 'Beta' },
    { id: 'proj-a', name: 'Alpha' },
  ];

  it('emits one section per project, labeled by project name, in project-list order', () => {
    const items = [
      item('a1', { projectId: 'proj-a' }),
      item('b1', { projectId: 'proj-b', updatedAt: YESTERDAY_1000 }),
      item('b2', { projectId: 'proj-b', updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['Beta', 'Alpha']);
    expect(idsOf(groups, 'Beta')).toEqual(['b2', 'b1']);
    expect(idsOf(groups, 'Alpha')).toEqual(['a1']);
  });

  it('omits sections with zero matching sessions', () => {
    const items = [item('a1', { projectId: 'proj-a' })];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['Alpha']);
  });

  it('surfaces pinned items in a leading Pinned section ahead of the project sections', () => {
    const items = [item('a1', { projectId: 'proj-a' }), item('b-pin', { projectId: 'proj-b', pinned: true })];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['Pinned', 'Alpha']);
    expect(idsOf(groups, 'Pinned')).toEqual(['b-pin']);
  });

  it('groups sessions whose projectId is absent from the given project list into a trailing section keyed by that id', () => {
    const items = [item('a1', { projectId: 'proj-a' }), item('orphan1', { projectId: 'proj-ghost' })];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['Alpha', 'proj-ghost']);
    expect(idsOf(groups, 'proj-ghost')).toEqual(['orphan1']);
  });

  it('returns an empty array for no items', () => {
    expect(arrangeSessions([], 'project', NOW, PROJECTS)).toEqual([]);
  });

  it('orders a project section by updatedAt, newest first', () => {
    const items = [
      item('a-old', { projectId: 'proj-a', updatedAt: EARLIER_MON }),
      item('a-new', { projectId: 'proj-a', updatedAt: TODAY_1100 }),
      item('a-mid', { projectId: 'proj-a', updatedAt: YESTERDAY_1000 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(idsOf(groups, 'Alpha')).toEqual(['a-new', 'a-mid', 'a-old']);
  });

  it('orders the unknown-project fallback section by updatedAt, newest first', () => {
    const items = [
      item('g-old', { projectId: 'proj-ghost', updatedAt: EARLIER_MON }),
      item('g-new', { projectId: 'proj-ghost', updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(idsOf(groups, 'proj-ghost')).toEqual(['g-new', 'g-old']);
  });

  it('orders multiple ghost-project sections by their newest session, after every known-project section', () => {
    const items = [
      item('a1', { projectId: 'proj-a', updatedAt: TODAY_1100 }),
      item('gh1-old', { projectId: 'proj-ghost1', updatedAt: EARLIER_MON }),
      item('gh2-new', { projectId: 'proj-ghost2', updatedAt: TODAY_0900 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['Alpha', 'proj-ghost2', 'proj-ghost1']);
  });

  it('tiebreaks ghost sections with identical newest activity by projectId ascending', () => {
    const items = [
      item('ghz1', { projectId: 'proj-ghost-z', updatedAt: TODAY_1100 }),
      item('ghy1', { projectId: 'proj-ghost-y', updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['proj-ghost-y', 'proj-ghost-z']);
  });

  it('lifts a non-project chat into a trailing "No project" section, after every ghost section (todo #346)', () => {
    const items = [
      item('a1', { projectId: 'proj-a', updatedAt: TODAY_1100 }),
      item('gh1', { projectId: 'proj-ghost', updatedAt: TODAY_0900 }),
      item('np1', { noProject: true, projectId: 'mainframe-no-project', updatedAt: YESTERDAY_1000 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['Alpha', 'proj-ghost', 'No project']);
    expect(idsOf(groups, 'No project')).toEqual(['np1']);
  });

  it('never buckets a non-project chat into a ghost section keyed by its scratch project id', () => {
    const items = [item('np1', { noProject: true, projectId: 'mainframe-no-project', updatedAt: TODAY_1100 })];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['No project']);
    expect(labels(groups)).not.toContain('mainframe-no-project');
  });

  it('keeps a pinned non-project chat in Pinned in project mode', () => {
    const items = [item('np-pin', { noProject: true, pinned: true, projectId: 'proj-a', updatedAt: TODAY_1100 })];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(labels(groups)).toEqual(['Pinned']);
    expect(idsOf(groups, 'Pinned')).toEqual(['np-pin']);
  });

  it('lifts a pinned session out of its project section and still orders the remainder by recency', () => {
    const items = [
      item('a-old', { projectId: 'proj-a', updatedAt: EARLIER_MON }),
      item('a-pin', { projectId: 'proj-a', pinned: true, updatedAt: YESTERDAY_1000 }),
      item('a-new', { projectId: 'proj-a', updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(idsOf(groups, 'Pinned')).toEqual(['a-pin']);
    expect(idsOf(groups, 'Alpha')).toEqual(['a-new', 'a-old']);
  });

  it('orders a multi-session Pinned group by recency in project mode (regression guard)', () => {
    const items = [
      item('pin-old', { projectId: 'proj-a', pinned: true, updatedAt: EARLIER_MON }),
      item('pin-new', { projectId: 'proj-b', pinned: true, updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'project', NOW, PROJECTS);
    expect(idsOf(groups, 'Pinned')).toEqual(['pin-new', 'pin-old']);
  });
});
