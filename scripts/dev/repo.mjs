import { execFileSync } from 'node:child_process';

/** What `pnpm design:refresh` commits. */
export const REFRESHED = ['design/canvas/project', 'design/canvas/desktop-capture.json'];

export const isRefreshed = (path) => REFRESHED.some((entry) => path === entry || path.startsWith(`${entry}/`));

export function repository(cwd) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).replace(/\n$/, '');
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
  };
}
