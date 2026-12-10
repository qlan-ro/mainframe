import { describe, expect, it } from 'vitest';
import type { AutomationRunSummary } from '../../contract';
import { EMPTY_LIBRARY, runsForAutomation, type LibraryCache } from '../library-cache';

const run = (id: string, automationId: string, startedAt = 1): AutomationRunSummary => ({
  id,
  automationId,
  status: 'running',
  trigger: { kind: 'manual' },
  startedAt,
  finishedAt: null,
  error: null,
});

describe('runsForAutomation', () => {
  it('deduplicates the same run seen in multiple scopes and sorts newest first', () => {
    const r1 = run('r1', 'a1', 1);
    const r2 = run('r2', 'a1', 5);
    const cache: LibraryCache = {
      'proj-a': { ...EMPTY_LIBRARY, runs: [r1, r2] },
      all: { ...EMPTY_LIBRARY, runs: [r1] }, // r1 duplicated across scopes
    };
    expect(runsForAutomation(cache, 'a1').map((r) => r.id)).toEqual(['r2', 'r1']);
  });

  it('excludes runs belonging to a different automation', () => {
    const cache: LibraryCache = { 'proj-a': { ...EMPTY_LIBRARY, runs: [run('r1', 'a1'), run('r2', 'a2')] } };
    expect(runsForAutomation(cache, 'a1').map((r) => r.id)).toEqual(['r1']);
  });
});
