import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

import { selectAreas } from '../../.github/scripts/ci-areas.mjs';

export const hash = (...parts) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 24);

/** What `pnpm design:refresh` commits. Only `fresh` checks may depend on it, since the keys of the others leave it out. */
export const REFRESHED = ['design/canvas/project', 'design/canvas/desktop-capture.json'];

export const isRefreshed = (path) => REFRESHED.some((entry) => path === entry || path.startsWith(`${entry}/`));

export const isCiFile = (path) => path.startsWith('.github/');

/** Editing a workflow selects every area on GitHub. That says nothing about the code, so it runs nothing here. */
export const codeAreas = (paths) => selectAreas(paths.filter((path) => !isCiFile(path)));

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
    /** Throws unless `commit` is checked out and nothing else is on disk. */
    requireExactly(commit) {
      const head = git('rev-parse', 'HEAD');
      if (head !== commit)
        throw new Error(
          `HEAD moved from ${commit.slice(0, 9)} to ${head.slice(0, 9)} meanwhile. Run the command again.`,
        );
      const dirty = git('status', '--porcelain', '--untracked-files=normal');
      if (dirty) throw new Error(`Commit or remove these first; only the commit is checked:\n${dirty}`);
    },
    /** The tracked files under `path` that hold one of the words. */
    grep(words, path) {
      try {
        return list('grep', '-lzwE', words, '--', path);
      } catch (error) {
        if (error.status === 1) return [];
        throw error;
      }
    },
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
