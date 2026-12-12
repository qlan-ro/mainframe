import { expect, it } from 'vitest';
import { worktreeRemovalNotice } from '../../src/sessions/worktree-removal';

it('says nothing when no removal was asked for or everything was removed', () => {
  expect(worktreeRemovalNotice(null)).toBeNull();
  expect(worktreeRemovalNotice('removed')).toBeNull();
});

it('names why a worktree was kept', () => {
  expect(worktreeRemovalNotice('uncommitted_changes')).toEqual({
    title: 'Worktree kept',
    body: 'It has uncommitted changes. Delete it from the branch menu when nothing in it is needed.',
  });
  expect(worktreeRemovalNotice('in_use')?.body).toContain('Another open session still uses it.');
  expect(worktreeRemovalNotice('unpushed_commits')?.body).toContain('no branch, tag or remote holds');
  expect(worktreeRemovalNotice('refused')?.body).toContain('could not confirm');
});

it('tells a kept branch apart from a kept worktree', () => {
  expect(worktreeRemovalNotice('branch_kept')?.title).toBe('Worktree deleted, branch kept');
});
