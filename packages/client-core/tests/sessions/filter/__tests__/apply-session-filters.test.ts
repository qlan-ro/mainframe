import { describe, it, expect } from 'vitest';
import { type SessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { applySessionFilters } from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import type { SyntheticTag } from '@qlan-ro/mainframe-types';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function item(
  id: string,
  projectId: string,
  tags: string[],
  detectedPrs: { url: string; owner: string; repo: string; number: number; source: 'created' | 'mentioned' }[] = [],
  worktreePath?: string,
): SessionItem {
  return {
    id,
    status: 'regular',
    custom: {
      projectId,
      adapterId: 'claude',
      tags,
      pinned: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs,
      worktreeMissing: false,
      temporary: false,
      noProject: false,
      transcriptMissing: false,
      updatedAt: 1748779200000,
      worktreePath,
    },
  };
}

const PR = [{ url: 'u', owner: 'o', repo: 'r', number: 1, source: 'created' as const }];

const s1 = item('s1', 'proj-a', ['bug', 'urgent']);
const s2 = item('s2', 'proj-a', ['bug'], [], '/wt');
const s3 = item('s3', 'proj-b', ['perf'], PR);
const s4 = item('s4', 'proj-c', []);

/** A non-project chat: same shape as the daemon's hidden scratch project id. */
function noProjectItem(id: string): SessionItem {
  const base = item(id, 'mainframe-no-project', []);
  return { ...base, custom: { ...base.custom, noProject: true } };
}

// ---------------------------------------------------------------------------
// applySessionFilters
// ---------------------------------------------------------------------------

type Case = [
  name: string,
  filterProjectIds: string[],
  tags: string[],
  synthetic: SyntheticTag[],
  expectedIds: string[],
];

describe('applySessionFilters — single filter dimension', () => {
  it.each<Case>([
    ['returns all 4 items when no filters are active (empty project scope)', [], [], [], ['s1', 's2', 's3', 's4']],
    ['returns only items belonging to proj-a', ['proj-a'], [], [], ['s1', 's2']],
    ['returns items that have the tag "bug"', [], ['bug'], [], ['s1', 's2']],
    ['returns only items that have both "bug" and "urgent"', [], ['bug', 'urgent'], [], ['s1']],
    ['returns only items with detectedPrs (has-pr)', [], [], ['has-pr'], ['s3']],
    ['returns only items with a worktreePath (has-worktree)', [], [], ['has-worktree'], ['s2']],
  ])('%s', (_name, filterProjectIds, tags, synthetic, expectedIds) => {
    const result = applySessionFilters([s1, s2, s3, s4], {
      filterProjectIds: new Set(filterProjectIds),
      statusFilter: 'all',
      selectedTags: new Set(tags),
      selectedSynthetic: new Set<SyntheticTag>(synthetic),
    });
    expect(result.map((i) => i.id)).toEqual(expectedIds);
  });
});

describe('applySessionFilters — multi-project scope', () => {
  it('keeps items from any of two scoped projects, excluding a third', () => {
    const result = applySessionFilters([s1, s2, s3, s4], {
      filterProjectIds: new Set(['proj-a', 'proj-b']),
      statusFilter: 'all',
      selectedTags: new Set(),
      selectedSynthetic: new Set(),
    });
    expect(result.map((i) => i.id)).toEqual(['s1', 's2', 's3']);
  });

  it('keeps items from all three projects when the scope names all of them', () => {
    const result = applySessionFilters([s1, s2, s3, s4], {
      filterProjectIds: new Set(['proj-a', 'proj-b', 'proj-c']),
      statusFilter: 'all',
      selectedTags: new Set(),
      selectedSynthetic: new Set(),
    });
    expect(result.map((i) => i.id)).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('returns no items when the scope names projects none of the items belong to', () => {
    const result = applySessionFilters([s1, s2, s3, s4], {
      filterProjectIds: new Set(['proj-x', 'proj-y']),
      statusFilter: 'all',
      selectedTags: new Set(),
      selectedSynthetic: new Set(),
    });
    expect(result).toEqual([]);
  });
});

describe('applySessionFilters — cross-dimension AND-match', () => {
  it.each<Case>([
    ['returns only proj-a items that also have "urgent"', ['proj-a'], ['urgent'], [], ['s1']],
    ['returns only items that have "bug" AND have a worktreePath', [], ['bug'], ['has-worktree'], ['s2']],
    ['returns empty array when no items match project + tag combination', ['proj-a'], ['perf'], [], []],
    ['combines a two-project scope with a tag filter', ['proj-a', 'proj-b'], ['perf'], [], ['s3']],
  ])('%s', (_name, filterProjectIds, tags, synthetic, expectedIds) => {
    const result = applySessionFilters([s1, s2, s3, s4], {
      filterProjectIds: new Set(filterProjectIds),
      statusFilter: 'all',
      selectedTags: new Set(tags),
      selectedSynthetic: new Set<SyntheticTag>(synthetic),
    });
    expect(result.map((i) => i.id)).toEqual(expectedIds);
  });
});

describe('applySessionFilters — No project alongside selected projects (todo #572)', () => {
  it.each([['proj-a'], ['proj-a', 'proj-b']].map((ids) => [ids]))('keeps No project with scope %j', (ids) => {
    const np = noProjectItem('np1');
    const result = applySessionFilters([s1, np, s4], {
      filterProjectIds: new Set(ids),
      statusFilter: 'all',
      selectedTags: new Set(),
      selectedSynthetic: new Set(),
    });
    expect(result.map((i) => i.id)).toEqual(['s1', 'np1']);
  });

  it('keeps a non-project chat when no project scope is active', () => {
    const np = noProjectItem('np1');
    const result = applySessionFilters([s1, np], {
      filterProjectIds: new Set(),
      statusFilter: 'all',
      selectedTags: new Set(),
      selectedSynthetic: new Set(),
    });
    expect(result.map((i) => i.id)).toEqual(['s1', 'np1']);
  });
});

describe('applySessionFilters — status', () => {
  const withStatus = (id: string, custom: Partial<SessionItem['custom']>): SessionItem => {
    const base = item(id, 'proj-a', []);
    return { ...base, custom: { ...base.custom, ...custom } };
  };
  const running = withStatus('running', { displayStatus: 'working' });
  const gate = withStatus('gate', { displayStatus: 'waiting', hasPending: true });
  const childGate = withStatus('child-gate', { displayStatus: 'working', delegatedWaiting: true });
  const idle = withStatus('idle', {});

  it.each([
    ['all' as const, ['running', 'gate', 'child-gate', 'idle']],
    ['running' as const, ['running']],
    // A running chat whose delegated task waits is the user's to answer, so it counts here only.
    ['needs-you' as const, ['gate', 'child-gate']],
  ])('%s', (statusFilter, expected) => {
    const result = applySessionFilters([running, gate, childGate, idle], {
      filterProjectIds: new Set(),
      statusFilter,
      selectedTags: new Set(),
      selectedSynthetic: new Set(),
    });
    expect(result.map((i) => i.id)).toEqual(expected);
  });
});
