import { expect, it } from 'vitest';
import { failureText } from '../../../../../src/transcript/view-model/turn/failure-text';

it('names what failed, as the Whole Turn record does', () => {
  expect(failureText(['shell'], 0)).toBe('1 command failed');
  expect(failureText(['edit', 'write'], 0)).toBe('2 edits failed');
  expect(failureText(['delegate'], 0)).toBe('1 sub-agent failed');
});

it('says steps when the failures were of different kinds', () => {
  expect(failureText(['shell', 'read', 'shell'], 0)).toBe('3 steps failed');
});

it('says a failure a later step made good was retried, and nothing when none failed', () => {
  expect(failureText([], 2)).toBe('2 failed, retried');
  expect(failureText([], 0)).toBe('');
});
