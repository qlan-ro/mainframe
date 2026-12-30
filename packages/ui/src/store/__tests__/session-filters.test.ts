import { describe, it, expect, beforeEach } from 'vitest';
import { useSessionFilters } from '../session-filters';

const state = () => useSessionFilters.getState();

beforeEach(() => {
  useSessionFilters.setState({ selectedTags: new Set(), selectedSynthetic: new Set() });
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
});
