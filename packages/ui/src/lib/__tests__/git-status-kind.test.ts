import { expect, it } from 'vitest';
import { gitStatusKind } from '../git-status-kind';

it.each([
  ['A', 'added'],
  ['??', 'added'],
  ['D', 'deleted'],
  ['M', 'modified'],
  ['R', 'renamed'],
  ['C', 'renamed'],
  ['MM', 'modified'],
  ['AM', 'added'],
  ['RM', 'renamed'],
])('maps porcelain %s to %s', (code, kind) => {
  expect(gitStatusKind(code)).toBe(kind);
});
