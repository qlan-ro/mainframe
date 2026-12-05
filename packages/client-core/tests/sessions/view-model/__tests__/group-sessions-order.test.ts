import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import type { SessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { arrangeSessions } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
import type { SortMode, SessionGroupResult } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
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

describe("arrangeSessions mode 'status'", () => {
  it('orders By status needs-you, then running, then idle', () => {
    const items = [
      item('idle1', { displayStatus: 'idle' }),
      item('working1', { displayStatus: 'working' }),
      item('waiting1', { displayStatus: 'waiting', hasPending: true }),
      item('child-waiting1', { displayStatus: 'working', delegatedWaiting: true }),
    ];
    const groups = arrangeSessions(items, 'status', NOW);
    expect(labels(groups)).toEqual(['By status']);
    expect(idsOf(groups, 'By status')).toEqual(['child-waiting1', 'waiting1', 'working1', 'idle1']);
  });

  it('surfaces pinned items in a Pinned group ahead of By status', () => {
    const items = [item('idle1', { displayStatus: 'idle' }), item('pin1', { pinned: true, displayStatus: 'idle' })];
    const groups = arrangeSessions(items, 'status', NOW);
    expect(labels(groups)).toEqual(['Pinned', 'By status']);
    expect(idsOf(groups, 'Pinned')).toEqual(['pin1']);
    expect(idsOf(groups, 'By status')).toEqual(['idle1']);
  });

  it('resolves same-status ties by updatedAt descending while the rank order holds', () => {
    const items = [
      item('w1', { displayStatus: 'working', updatedAt: TODAY_0900 }),
      item('i-old', { displayStatus: 'idle', updatedAt: EARLIER_MON }),
      item('i-new', { displayStatus: 'idle', updatedAt: TODAY_1100 }),
    ];
    const groups = arrangeSessions(items, 'status', NOW);
    expect(idsOf(groups, 'By status')).toEqual(['w1', 'i-new', 'i-old']);
  });

  it('orders a multi-session Pinned group by recency in status mode', () => {
    const items = [
      item('p-old', { pinned: true, updatedAt: EARLIER_MON, displayStatus: 'idle' }),
      item('p-new', { pinned: true, updatedAt: TODAY_1100, displayStatus: 'idle' }),
    ];
    const groups = arrangeSessions(items, 'status', NOW);
    expect(idsOf(groups, 'Pinned')).toEqual(['p-new', 'p-old']);
  });
});

// ---------------------------------------------------------------------------
// arrangeSessions is independent of input order (shuffle invariance)
// ---------------------------------------------------------------------------

/** Deterministic PRNG (no Math.random, so a failing seed reproduces). */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Decorate-sort-undecorate shuffle — no indexed swaps, which noUncheckedIndexedAccess rejects. */
function seededShuffle(items: SessionItem[], seed: number): SessionItem[] {
  const rand = mulberry32(seed);
  return items
    .map((it) => ({ it, k: rand() }))
    .sort((a, b) => a.k - b.k)
    .map((e) => e.it);
}

function serialize(groups: SessionGroupResult[]): [string, string[]][] {
  return groups.map((g) => [g.label, g.items.map((i) => i.id)]);
}

describe('arrangeSessions is independent of input order', () => {
  const PROJECTS = [
    { id: 'proj-a', name: 'Alpha' },
    { id: 'proj-b', name: 'Beta' },
  ];

  const fixture: SessionItem[] = [
    item('p1', { projectId: 'proj-a', pinned: true, updatedAt: TODAY_1100, displayStatus: 'working', title: 'Zulu' }),
    item('p2', {
      projectId: 'proj-b',
      pinned: true,
      updatedAt: YESTERDAY_1000,
      displayStatus: 'idle',
      title: 'Yankee',
    }),
    item('a1', { projectId: 'proj-a', updatedAt: TODAY_0900, displayStatus: 'working', title: 'Bravo' }),
    item('a2', { projectId: 'proj-a', updatedAt: EARLIER_MON, displayStatus: 'waiting', title: 'Echo' }),
    // a2/a3 share updatedAt (planted tie).
    item('a3', { projectId: 'proj-a', updatedAt: EARLIER_MON, displayStatus: 'idle', title: 'Foxtrot' }),
    item('b1', { projectId: 'proj-b', updatedAt: TODAY_1100, displayStatus: 'idle', title: 'Same Title' }),
    // b1/b2 share a title (planted tie).
    item('b2', { projectId: 'proj-b', updatedAt: YESTERDAY_1000, displayStatus: 'working', title: 'Same Title' }),
    item('g1', { projectId: 'proj-ghost1', updatedAt: TODAY_0900, displayStatus: 'waiting', title: 'Golf' }),
    item('g2', { projectId: 'proj-ghost2', updatedAt: EARLIER_MON, displayStatus: 'working', title: 'Hotel' }),
    item('g3', { projectId: 'proj-ghost1', updatedAt: EARLIER_MON, displayStatus: 'idle', title: 'India' }),
  ];

  const MODES: SortMode[] = ['recent', 'name', 'status', 'project'];
  const SEEDS = [1, 2, 3, 7, 42];

  for (const mode of MODES) {
    for (const seed of SEEDS) {
      it(`mode '${mode}' seed ${seed}: shuffled input yields identical output`, () => {
        const expected = serialize(arrangeSessions(fixture, mode, NOW, PROJECTS));
        const shuffled = seededShuffle(fixture, seed);
        const actual = serialize(arrangeSessions(shuffled, mode, NOW, PROJECTS));
        expect(actual).toEqual(expected);
      });
    }
  }
});

// ---------------------------------------------------------------------------
// Clock changes — a day is 23 or 25 hours long, so "24 hours ago" is not yesterday
// ---------------------------------------------------------------------------

describe('arrangeSessions — yesterday across a clock change', () => {
  const zone = process.env['TZ'];
  beforeAll(() => {
    process.env['TZ'] = 'America/New_York';
  });
  afterAll(() => {
    if (zone === undefined) delete process.env['TZ'];
    else process.env['TZ'] = zone;
  });

  const groupOf = (updatedAt: number, now: number) =>
    arrangeSessions([item('a', { updatedAt })], 'recent', now)[0]!.label;

  it('keeps Sunday under Yesterday just after midnight on the Monday after a 23-hour day', () => {
    // 2026-03-08 loses 02:00–03:00; 24 h before Monday 00:30 is Saturday 23:30.
    const now = new Date(2026, 2, 9, 0, 30).getTime();
    expect(new Date(now - 86_400_000).getDate()).toBe(7);
    expect(groupOf(new Date(2026, 2, 8, 20, 0).getTime(), now)).toBe('Yesterday');
    expect(groupOf(new Date(2026, 2, 7, 23, 45).getTime(), now)).toBe('Earlier');
  });

  it('keeps Saturday under Yesterday late on a 25-hour Sunday', () => {
    // 2026-11-01 repeats 01:00–02:00; 24 h before Sunday 23:30 is still Sunday.
    const now = new Date(2026, 10, 1, 23, 30).getTime();
    expect(new Date(now - 86_400_000).getDate()).toBe(1);
    expect(groupOf(new Date(2026, 9, 31, 12, 0).getTime(), now)).toBe('Yesterday');
    expect(groupOf(new Date(2026, 10, 1, 0, 10).getTime(), now)).toBe('Today');
  });
});
