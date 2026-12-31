import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

import { selectAreas } from '../../.github/scripts/ci-areas.mjs';

export const hash = (...parts) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 24);

/** What `pnpm design:refresh` commits. No other check reads it. */
export const REFRESHED = ['design/canvas/project', 'design/canvas/desktop-capture.json'];

export const isRefreshed = (path) => REFRESHED.some((entry) => path === entry || path.startsWith(`${entry}/`));

const workflowAreas = selectAreas(['.github/workflows/pr.yml']).length;

/** Editing a workflow selects every area on GitHub. That says nothing about the code, so it runs nothing here. */
export const codeAreas = (paths) => selectAreas(paths.filter((path) => selectAreas([path]).length < workflowAreas));

export function repository(cwd) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).replace(/\n$/, '');
  const list = (...args) =>
    git(...args)
      .split('\0')
      .filter(Boolean);
  return {
    git,
    treeOf: (commit) => git('rev-parse', '--verify', '--quiet', `${commit}^{tree}`),
    mergeBase: (base, commit) => git('merge-base', base, commit),
    commonDir: () => git('rev-parse', '--path-format=absolute', '--git-common-dir'),
    /** Both sides of a rename, as GitHub selects them. */
    changed(base, commit) {
      const fields = list('diff', '--name-status', '-z', '--no-renames', base, commit, '--');
      return fields.flatMap((status, i) => (i % 2 ? [] : [{ status, path: fields[i + 1] }]));
    },
    /** Every file of a commit as [path, "mode type blob"], without the refreshed boards. */
    files: (commit) =>
      list('ls-tree', '-r', '-z', commit)
        .map((line) => line.split('\t').reverse())
        .filter(([path]) => !isRefreshed(path)),
  };
}
