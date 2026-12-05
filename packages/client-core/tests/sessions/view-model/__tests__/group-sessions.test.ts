import { describe, it, expect } from 'vitest';
import { arrangeSessions, SESSION_SORTS } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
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

describe('SESSION_SORTS', () => {
  it('exposes recent / name / status / project options in order', () => {
    expect(SESSION_SORTS.map((s) => s.id)).toEqual(['recent', 'name', 'status', 'project']);
  });

  it('labels each option', () => {
    expect(SESSION_SORTS.map((s) => s.label)).toEqual(['Recent activity', 'Name (A–Z)', 'Status', 'Project']);
  });
});

// ---------------------------------------------------------------------------
// mode 'recent' — Pinned + time buckets (Today / Yesterday / Earlier)
// ---------------------------------------------------------------------------

describe("arrangeSessions mode 'recent'", () => {
  it('emits exactly Pinned, Today, Yesterday, Earlier (non-empty, in order)', () => {
    const items = [
      item('pin1', { pinned: true, updatedAt: EARLIER_MON }),
      item('today1', { updatedAt: TODAY_1100 }),
      item('yest1', { updatedAt: YESTERDAY_1000 }),
      item('old1', { updatedAt: EARLIER_MON }),
    ];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(labels(groups)).toEqual(['Pinned', 'Today', 'Yesterday', 'Earlier']);
  });

  it('excludes pinned items from the time buckets', () => {
    const items = [item('pin1', { pinned: true, updatedAt: TODAY_1100 }), item('today1', { updatedAt: TODAY_1100 })];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(idsOf(groups, 'Pinned')).toEqual(['pin1']);
    expect(idsOf(groups, 'Today')).toEqual(['today1']);
  });

  it('orders within the Today bucket by updatedAt desc', () => {
    const items = [item('early', { updatedAt: TODAY_0900 }), item('late', { updatedAt: TODAY_1100 })];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(idsOf(groups, 'Today')).toEqual(['late', 'early']);
  });

  it('omits the Pinned group when there are no pinned items', () => {
    const items = [item('today1', { updatedAt: TODAY_1100 })];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(labels(groups)).toEqual(['Today']);
  });

  it('omits empty time buckets', () => {
    const items = [item('old1', { updatedAt: EARLIER_MON })];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(labels(groups)).toEqual(['Earlier']);
  });

  it('returns an empty array for no items', () => {
    expect(arrangeSessions([], 'recent', NOW)).toEqual([]);
  });

  it('lifts a non-project chat into a trailing "No project" section, after Earlier (todo #346)', () => {
    const items = [
      item('today1', { updatedAt: TODAY_1100 }),
      item('old1', { updatedAt: EARLIER_MON }),
      item('np1', { noProject: true, projectId: 'mainframe-no-project', updatedAt: YESTERDAY_1000 }),
    ];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(labels(groups)).toEqual(['Today', 'Earlier', 'No project']);
    expect(idsOf(groups, 'No project')).toEqual(['np1']);
  });

  it('orders the "No project" section by updatedAt, newest first', () => {
    const items = [
      item('np-old', { noProject: true, updatedAt: EARLIER_MON }),
      item('np-new', { noProject: true, updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(idsOf(groups, 'No project')).toEqual(['np-new', 'np-old']);
  });

  it('keeps a pinned non-project chat in Pinned, not in "No project"', () => {
    const items = [item('np-pin', { noProject: true, pinned: true, updatedAt: TODAY_1100 })];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(labels(groups)).toEqual(['Pinned']);
    expect(idsOf(groups, 'Pinned')).toEqual(['np-pin']);
  });

  it('omits the "No project" group when no session is project-less', () => {
    const items = [item('today1', { updatedAt: TODAY_1100 })];
    const groups = arrangeSessions(items, 'recent', NOW);
    expect(labels(groups)).not.toContain('No project');
  });
});

// ---------------------------------------------------------------------------
// mode 'name' — Pinned + a single A–Z group
// ---------------------------------------------------------------------------

describe("arrangeSessions mode 'name'", () => {
  it('emits Pinned then A–Z, with rest alphabetised by title', () => {
    const items = [
      item('p', { pinned: true, title: 'Zeta pinned' }),
      item('c', { title: 'Charlie' }),
      item('a', { title: 'Alpha' }),
      item('b', { title: 'Bravo' }),
    ];
    const groups = arrangeSessions(items, 'name', NOW);
    expect(labels(groups)).toEqual(['Pinned', 'A–Z']);
    expect(idsOf(groups, 'A–Z')).toEqual(['a', 'b', 'c']);
  });

  it('omits the Pinned group when no items are pinned', () => {
    const items = [item('b', { title: 'Bravo' }), item('a', { title: 'Alpha' })];
    const groups = arrangeSessions(items, 'name', NOW);
    expect(labels(groups)).toEqual(['A–Z']);
    expect(idsOf(groups, 'A–Z')).toEqual(['a', 'b']);
  });

  it('resolves identical titles by updatedAt descending while distinct titles stay alphabetical', () => {
    const items = [
      item('c', { title: 'Charlie' }),
      item('a-old', { title: 'Alpha', updatedAt: EARLIER_MON }),
      item('a-new', { title: 'Alpha', updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'name', NOW);
    expect(idsOf(groups, 'A–Z')).toEqual(['a-new', 'a-old', 'c']);
  });

  it('orders a multi-session Pinned group by recency in name mode', () => {
    const items = [
      item('p-old', { pinned: true, updatedAt: EARLIER_MON, title: 'B' }),
      item('p-new', { pinned: true, updatedAt: TODAY_1100, title: 'A' }),
    ];
    const groups = arrangeSessions(items, 'name', NOW);
    expect(idsOf(groups, 'Pinned')).toEqual(['p-new', 'p-old']);
  });
});

// ---------------------------------------------------------------------------
// mode 'status' — a single By status group ranked needs-you→running→idle
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// mode 'project' — Pinned + one section per project (project-list order)
// ---------------------------------------------------------------------------
