export const baseName = (path: string) => path.split('/').pop();

interface Checkout {
  path: string;
  branch?: string;
}

/**
 * Git names the real path of a worktree, which differs from the one its sessions know when the
 * project was opened through a symlink. A branch is checked out in one worktree only.
 */
export function isSameWorktree(a: Checkout, b: Checkout): boolean {
  return a.path === b.path || (!!a.branch && a.branch === b.branch && baseName(a.path) === baseName(b.path));
}
