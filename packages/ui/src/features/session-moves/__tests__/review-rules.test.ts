import { expect, it } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { MAX_MOVE_BYTES } from '@qlan-ro/mainframe-types';
import { describeProblem, secretFiles, sizeProblem } from '../review-rules';
import { reviewOf } from './hand-off-fixtures';

it('refuses changes over 50 MB with their size, and takes exactly 50', () => {
  expect(sizeProblem(reviewOf({ payloadBytes: MAX_MOVE_BYTES }).git)).toBeUndefined();
  expect(sizeProblem(reviewOf({ payloadBytes: 73 * 1024 * 1024 }).git)).toEqual({
    title: 'The changes are 73 MB',
    detail: 'The limit is 50 MB. Commit and push the branch, then try again.',
  });
  expect(sizeProblem(reviewOf({ payloadBytes: MAX_MOVE_BYTES + 1 }).git)?.title).toBe('The changes are 51 MB');
});

it('knows which secrets are new, and counts the ones the worker left out', () => {
  expect(secretFiles(reviewOf().git)).toMatchObject({ fresh: [], rest: undefined, all: undefined });
  const secrets = { total: 5, items: ['.env', 'deploy.pem'] };
  const unstaged = { total: 1, items: [{ kind: 'added' as const, path: '.env' }] };
  expect(secretFiles(reviewOf({ secrets, unstaged }).git)).toEqual({
    fresh: ['.env'],
    freshText: '.env',
    rest: 'deploy.pem and 3 more',
    all: '.env, deploy.pem and 3 more',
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

it.each([
  ['move_symlink', 'docs/a: b.md', 'symbolic links are not moved', 'A symbolic link changed: docs/a: b.md'],
  [
    'move_submodule',
    'vendor/lib',
    'submodules and nested repositories are not moved',
    'A submodule changed: vendor/lib',
  ],
])('names the entry behind a %s refusal', (code, path, why, title) => {
  const error = new ApiRequestError(`Unsupported entry ${path}: ${why}`, [], 409, code);
  expect(describeProblem(error)).toEqual({ title, detail: expect.stringContaining('Commit and push the branch') });
});

it('shows the worker’s own words for any other refusal', () => {
  expect(describeProblem(new ApiRequestError('A rebase is in progress.', [], 409)).title).toBe(
    'A rebase is in progress.',
  );
});
