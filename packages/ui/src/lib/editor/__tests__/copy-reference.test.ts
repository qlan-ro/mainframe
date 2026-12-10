import { expect, it } from 'vitest';
import { buildReferenceForCm } from '../copy-reference';

it.each([
  ['a 1-based line from the 0-based cursor', 'src/auth.ts', undefined, 'src/auth.ts:5'],
  ['the word under the cursor', 'src/auth.ts', 'validate', 'src/auth.ts:5 (validate)'],
  ['an unsaved buffer', undefined, undefined, 'untitled:5'],
])('copies %s', (_name, path, word, reference) => {
  expect(buildReferenceForCm(path, 4, word)).toBe(reference);
});
