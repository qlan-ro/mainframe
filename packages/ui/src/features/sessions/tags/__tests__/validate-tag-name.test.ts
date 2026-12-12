import { expect, it } from 'vitest';
import { validateTagName, tagNameErrorMessage } from '../validate-tag-name';

it.each([
  ['alpha', null],
  ['AB', null],
  ['  alpha  ', null],
  ['a', 'Tag name must be at least 2 characters'],
  ['x'.repeat(25), 'Tag name must be 24 characters or fewer'],
  ['mf:system', 'Tag names may not use the mf: prefix'],
  ['bad name', 'Only lowercase letters, numbers, and hyphens allowed'],
])('%j: %s', (input, message) => {
  const error = validateTagName(input);
  expect(error && tagNameErrorMessage(error)).toBe(message);
});
