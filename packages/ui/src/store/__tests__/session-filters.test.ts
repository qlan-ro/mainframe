import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSessionFilters, soleProjectId } from '../session-filters';

const SCOPED_KEY = 'mf:filterProjectIds::local';
const OLD_SCOPED_KEY = 'mf:filterProjectId::local';
const state = () => useSessionFilters.getState();

beforeEach(() => {
  setActiveDaemon({ id: 'local', kind: 'local', label: 'Local', baseUrl: 'http://127.0.0.1:0', token: null });
  useSessionFilters.setState({ filterProjectIds: new Set(), selectedTags: new Set(), selectedSynthetic: new Set() });
  localStorage.removeItem(SCOPED_KEY);
  localStorage.removeItem(OLD_SCOPED_KEY);
});

describe('project scope', () => {
  it('toggles ids in and out, persisting the set and removing the key once empty', () => {
    state().toggleFilterProject('proj-1');
    state().toggleFilterProject('proj-2');
    expect(state().filterProjectIds).toEqual(new Set(['proj-1', 'proj-2']));
    expect(soleProjectId(state().filterProjectIds)).toBeNull();
    expect(localStorage.getItem(SCOPED_KEY)).toBe('["proj-1","proj-2"]');
    state().toggleFilterProject('proj-1');
    expect(state().filterProjectIds).toEqual(new Set(['proj-2']));
    expect(soleProjectId(state().filterProjectIds)).toBe('proj-2');
    state().toggleFilterProject('proj-2');
    expect(state().filterProjectIds).toEqual(new Set());
    expect(soleProjectId(state().filterProjectIds)).toBeNull();
    expect(localStorage.getItem(SCOPED_KEY)).toBeNull();
  });

  it('removeFilterProject drops only a present id', () => {
    state().removeFilterProject('proj-1');
    expect(state().filterProjectIds).toEqual(new Set());
    state().toggleFilterProject('proj-1');
    state().toggleFilterProject('proj-2');
    state().removeFilterProject('proj-1');
    expect(state().filterProjectIds).toEqual(new Set(['proj-2']));
  });

  it('clearProjectFilter empties the set and removes the key', () => {
    state().toggleFilterProject('proj-1');
    state().toggleFilterProject('proj-2');
    state().clearProjectFilter();
    expect(state().filterProjectIds).toEqual(new Set());
    expect(localStorage.getItem(SCOPED_KEY)).toBeNull();
  });

  it('loads the scope at import, migrating the old singular key once', async () => {
    localStorage.setItem(SCOPED_KEY, '["proj-seed-a","proj-seed-b"]');
    localStorage.setItem(OLD_SCOPED_KEY, 'proj-ignored');
    vi.resetModules();
    const seeded = (await import('../session-filters')).useSessionFilters;
    expect(seeded.getState().filterProjectIds).toEqual(new Set(['proj-seed-a', 'proj-seed-b']));

    localStorage.removeItem(SCOPED_KEY);
    localStorage.setItem(OLD_SCOPED_KEY, 'proj-legacy');
    vi.resetModules();
    const migrated = (await import('../session-filters')).useSessionFilters;
    expect(migrated.getState().filterProjectIds).toEqual(new Set(['proj-legacy']));
    expect(localStorage.getItem(SCOPED_KEY)).toBe('["proj-legacy"]');
    expect(localStorage.getItem(OLD_SCOPED_KEY)).toBeNull();

    localStorage.removeItem(SCOPED_KEY);
    vi.resetModules();
    const empty = (await import('../session-filters')).useSessionFilters;
    expect(empty.getState().filterProjectIds).toEqual(new Set());
    expect(localStorage.getItem(SCOPED_KEY)).toBeNull();
  });
});

describe('tag filters', () => {
  it('toggleTag and toggleSynthetic add on the first call and remove on the second', () => {
    state().toggleTag('rust');
    state().toggleSynthetic('has-pr');
    expect(state().selectedTags).toEqual(new Set(['rust']));
    expect(state().selectedSynthetic).toEqual(new Set(['has-pr']));
    state().toggleTag('rust');
    state().toggleSynthetic('has-pr');
    expect(state().selectedTags.size).toBe(0);
    expect(state().selectedSynthetic.size).toBe(0);
  });

  it('clearFilters resets the scope, tags and synthetic tags', () => {
    state().toggleFilterProject('proj-1');
    state().toggleTag('go');
    state().toggleSynthetic('has-worktree');
    state().clearFilters();
    expect(state().filterProjectIds).toEqual(new Set());
    expect(state().selectedTags.size).toBe(0);
    expect(state().selectedSynthetic.size).toBe(0);
    expect(localStorage.getItem(SCOPED_KEY)).toBeNull();
  });
});
