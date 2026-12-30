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
  expect(worktreeRemovalNotice('ignored_files')?.body).toContain('ignored files that are nowhere else');
  expect(worktreeRemovalNotice('refused')?.body).toContain('could not confirm');
});

it('tells a kept branch apart from a kept worktree', () => {
  expect(worktreeRemovalNotice('branch_kept')?.title).toBe('Worktree deleted, branch kept');
});

const clean = {
  path: '/wt/plans',
  reason: null,
  keepBranch: false,
  base: 'main',
  unmerged: [],
  unmergedCount: 0,
  helpers: 0,
  linkedFiles: [],
  changedCopies: [],
};
const report = { path: 'qa/report.html', size: 84_000 };
const unknown = { safe: false, message: 'Mainframe couldn’t check it.', files: [], lost: [] };
it.each([
  ['merged work', clean, { safe: true, message: 'All its work is in main. The branch goes too.', files: [], lost: [] }],
  [
    'merged work with a sub-agent and a linked file',
    { ...clean, helpers: 1, linkedFiles: [report] },
    {
      safe: true,
      message: 'All its work is in main. The branch and a finished sub-agent go too.',
      files: [report],
      lost: [],
    },
  ],
  [
    'one commit of its own',
    { ...clean, keepBranch: true, unmerged: ['Round the badge count'], unmergedCount: 1 },
    {
      safe: true,
      warning: 'One commit isn’t in main: “Round the badge count”.',
      message: 'The branch stays, so you keep it.',
      files: [],
      lost: [],
    },
  ],
  [
    'many commits and its own .env',
    { ...clean, keepBranch: true, unmerged: ['Third', 'Second'], unmergedCount: 3, changedCopies: ['.env'] },
    {
      safe: true,
      warning: '3 commits aren’t in main: “Third” and 2 more.',
      message: 'The branch stays, so you keep them.',
      files: [],
      lost: ['.env'],
    },
  ],
  [
    'merged work and ignored files that are nowhere else',
    { ...clean, changedCopies: ['.env', 'data/dev.db', 'notes/a.md', 'notes/b.md', 'notes/c.md'] },
    {
      safe: true,
      message: 'All its work is in main. The branch goes too.',
      files: [],
      lost: ['.env', 'data/dev.db', 'notes/a.md', 'notes/b.md', 'notes/c.md'],
    },
  ],
  [
    'a shared worktree',
    { ...clean, reason: 'another open session uses it' },
    { safe: false, message: 'Another open session uses it.', files: [], lost: [] },
  ],
  ['no answer', null, unknown],
  ['an answer about another folder', { ...clean, path: '/wt/other' }, unknown],
  ['a reason without words', { ...clean, reason: '' }, unknown],
])('says what goes and what stays with the worktree: %s', (_name, check, verdict) => {
  expect(worktreeVerdict(check, '/wt/plans')).toEqual(verdict);
});
