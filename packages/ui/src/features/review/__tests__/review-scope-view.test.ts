import { expect, it } from 'vitest';
import { scopeHeaderView } from '../review-scope-view';

const known = { branch: 'feat/x', baseBranch: 'main', mergeBase: 'abc1234def5678' };

it.each([
  ['branch', known, 'feat/x ↔ main · abc1234'],
  ['branch', { ...known, mergeBase: null }, 'feat/x ↔ main'],
  ['branch', { ...known, baseBranch: null }, null],
  ['branch', { ...known, branch: null }, null],
  ['uncommitted', known, null],
  ['session', known, null],
] as const)('compares on the %s scope with %j as %s', (scope, source, line) => {
  expect(scopeHeaderView(scope, source).compareLine).toBe(line);
});
