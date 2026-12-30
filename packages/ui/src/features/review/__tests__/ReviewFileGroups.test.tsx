import { expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { byId, click, git, missing, openReview, rows } from './review-panel-fixture';

const deleted = (path: string) => ({ path, status: 'D', version: `${path}-gone` });
const added = (path: string, oldPath?: string) => ({ path, status: '??', version: `${path}-new`, oldPath });

/** `contents` holds [before, after] for a path that is asked for with the place it came from. */
function changes(files: object[], stat: Record<string, [number, number]>, contents: Record<string, [string, string]>) {
  git.getGitWorkingTree.mockResolvedValue({ files, treeState: 'tree-1' });
  const counts = Object.entries(stat).map(([path, [additions, deletions]]) => ({ path, additions, deletions }));
  const sum = (side: 'additions' | 'deletions') => counts.reduce((total, file) => total + file[side], 0);
  git.getWorkingStat.mockResolvedValue({
    files: counts,
    totalAdditions: sum('additions'),
    totalDeletions: sum('deletions'),
  });
  git.getWorkingDiff.mockImplementation(
    async (_port: number, _project: string, path: string, from: { oldPath?: string }) => {
      const [original, modified] = (from.oldPath && contents[path]) || ['old', 'new'];
      return { original, modified, diff: '', source: 'git' };
    },
  );
}

it('folds a moved file into one row at the end that asks for no reading', async () => {
  changes(
    [
      deleted('test/aud.json'),
      added('src/prices/aud.json', 'test/aud.json'),
      { path: 'src/a.ts', status: 'M', version: 'a-1' },
    ],
    { 'test/aud.json': [0, 30], 'src/prices/aud.json': [30, 0], 'src/a.ts': [4, 2] },
    {},
  );
  await openReview();

  expect(await screen.findByRole('button', { name: /1 moved file/ })).toBeInTheDocument();
  expect(rows()).toEqual(['Ma.ts']);
  expect(byId('file-counts').textContent).toBe('2 files · +4 −2');
  expect(byId('viewed-counter')).toHaveTextContent('0/1 viewed');
  expect(byId('commit-unviewed-warning')).toHaveTextContent(/^1 file not viewed$/);

  await click('group-moved');
  const moved = within(byId('group-files')).getByRole('listitem');
  expect(moved).toHaveTextContent('aud.jsontest → src/prices');
  missing('diff');
});

it.each([
  ['its text changed too', '{ "aud": 1 }', 2],
  ['nothing in it did', '{}', 1],
])('reads a file Git calls renamed to see whether %s', async (_reason, now, left) => {
  changes(
    [
      { path: 'src/prices/aud.json', status: 'R', oldPath: 'test/aud.json', version: 'aud-1' },
      { path: 'src/a.ts', status: 'M', version: 'a-1' },
    ],
    { 'src/prices/aud.json': [1, 1] },
    { 'src/prices/aud.json': ['{}', now] },
  );
  await openReview();
  await waitFor(() =>
    expect(git.getWorkingDiff).toHaveBeenCalledWith(
      31415,
      'proj-1',
      'src/prices/aud.json',
      expect.objectContaining({ oldPath: 'test/aud.json' }),
    ),
  );
  await waitFor(() => expect(rows()).toHaveLength(left));
});

it('folds generated files at the end, where each still opens its changes', async () => {
  changes(
    [
      { path: 'pnpm-lock.yaml', status: 'M', version: 'l-1' },
      { path: 'src/a.ts', status: 'M', version: 'a-1' },
    ],
    { 'pnpm-lock.yaml': [900, 100], 'src/a.ts': [4, 2] },
    {},
  );
  await openReview();
  expect(rows()).toEqual(['Ma.ts']);
  expect(byId('viewed-counter')).toHaveTextContent('0/1 viewed');

  await click('group-generated');
  await click('generated-pnpm-lock.yaml');
  expect(await screen.findByTestId('diff')).toBeInTheDocument();
  expect(byId('file-toolbar-stat').textContent).toBe('+900−100');
  missing('review-viewed-toggle');
});
