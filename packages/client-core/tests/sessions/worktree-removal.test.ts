import { expect, it } from 'vitest';
import { worktreeRemovalNotice, worktreeVerdict } from '../../src/sessions/worktree-removal';

it('says nothing when no removal was asked for or everything was removed', () => {
  expect(worktreeRemovalNotice(null)).toBeNull();
  expect(worktreeRemovalNotice('removed')).toBeNull();
});

it('names why a worktree was kept', () => {
  expect(worktreeRemovalNotice('uncommitted_changes')).toEqual({
    title: 'Worktree kept',
    body: 'It has uncommitted changes. Delete it from the branch menu when nothing in it is needed.',
  });
  expect(worktreeRemovalNotice('in_use')?.body).toContain('A session still runs in it.');
  expect(worktreeRemovalNotice('unpushed_commits')?.body).toContain('no branch, tag or remote holds');
  expect(worktreeRemovalNotice('refused')?.body).toContain('could not confirm');
});

it('tells a kept branch apart from a kept worktree', () => {
  expect(worktreeRemovalNotice('branch_kept')?.title).toBe('Worktree deleted, branch kept');
});

const clean = { path: '/wt/plans', reason: null, keepBranch: false };
it.each([
  [
    'a clean worktree',
    clean,
    { safe: true, message: 'No unsaved work. Deleting it removes ignored files too, like .env.' },
  ],
  [
    'a branch with commits of its own',
    { ...clean, keepBranch: true },
    {
      safe: true,
      message:
        'No unsaved work. Deleting it removes ignored files too, like .env. Its branch has commits of its own and stays.',
    },
  ],
  [
    'a shared worktree',
    { ...clean, reason: 'another open session uses it' },
    { safe: false, message: 'Another open session uses it.' },
  ],
  ['no answer', null, { safe: false, message: 'Mainframe couldn’t check it.' }],
  [
    'an answer about another folder',
    { ...clean, path: '/wt/other' },
    { safe: false, message: 'Mainframe couldn’t check it.' },
  ],
  ['a reason without words', { ...clean, reason: '' }, { safe: false, message: 'Mainframe couldn’t check it.' }],
])('allows deleting only what the worker found safe: %s', (_name, check, verdict) => {
  expect(worktreeVerdict(check, '/wt/plans')).toEqual(verdict);
});
