import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { MAX_MOVE_BYTES } from '@qlan-ro/mainframe-types';
import { describeProblem, secretFiles, sizeProblem } from '../review-rules';
import { reviewOf } from './hand-off-fixtures';

const added = (...paths: string[]) => ({
  total: paths.length,
  items: paths.map((path) => ({ kind: 'added' as const, path })),
});

it('refuses changes over 50 MB with their size, and takes exactly 50', () => {
  expect(sizeProblem(reviewOf({ payloadBytes: MAX_MOVE_BYTES }).git)).toBeUndefined();
  expect(sizeProblem(reviewOf({ payloadBytes: 73 * 1024 * 1024 }).git)).toEqual({
    title: 'The changes are 73 MB',
    detail: 'The limit is 50 MB. Commit and push the branch, then hand off again.',
  });
  expect(sizeProblem(reviewOf({ payloadBytes: MAX_MOVE_BYTES + 1 }).git)?.title).toBe('The changes are 51 MB');
});

describe('environment files', () => {
  it('finds staged, unstaged and nested ones once, but not templates or deleted ones', () => {
    const staged = { total: 2, items: [...added('.env').items, { kind: 'deleted' as const, path: 'old/.env' }] };
    const unstaged = added('.env', 'api/.env.production', '.env.example', 'src/environment.ts', '.envrc');
    expect(secretFiles(reviewOf({ staged, unstaged }).git)).toEqual(['.env', 'api/.env.production', '.envrc']);
  });
});

it.each([
  ['move_lfs', /Git LFS/],
  ['move_submodule', /submodule/i],
  ['move_symlink', /symbolic link/i],
  ['move_too_large', /too large/],
])('explains the worker’s %s refusal', (code, title) => {
  expect(describeProblem(new ApiRequestError('raw text', [], 409, code)).title).toMatch(title);
});

it('shows the worker’s own words for any other refusal', () => {
  expect(describeProblem(new ApiRequestError('A rebase is in progress.', [], 409)).title).toBe(
    'A rebase is in progress.',
  );
});
