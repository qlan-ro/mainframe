/**
 * review-scope-view tests — the pure half of the review modal's scope switcher.
 *
 * Every expectation is a stated literal; nothing here re-derives the labels or
 * the comparison string from the module's own tables.
 */
import { describe, it, expect } from 'vitest';
import { scopeHeaderView } from '../review-scope-view';

const BRANCH_SOURCE = { branch: 'feat/x', baseBranch: 'main', mergeBase: 'abc1234def5678' };

describe('scopeHeaderView — comparison line', () => {
  it('drops the merge base when the daemon did not report one', () => {
    expect(scopeHeaderView('branch', { branch: 'feat/x', baseBranch: 'main', mergeBase: null }).compareLine).toBe(
      'feat/x ↔ main',
    );
  });

  it('is null while either end of the comparison is unknown', () => {
    expect(scopeHeaderView('branch', { branch: 'feat/x', baseBranch: null, mergeBase: 'abc' }).compareLine).toBeNull();
    expect(scopeHeaderView('branch', { branch: null, baseBranch: 'main', mergeBase: 'abc' }).compareLine).toBeNull();
  });

  it('is null on the other two scopes even when a base is known', () => {
    expect(scopeHeaderView('uncommitted', BRANCH_SOURCE).compareLine).toBeNull();
    expect(scopeHeaderView('session', BRANCH_SOURCE).compareLine).toBeNull();
  });
});
