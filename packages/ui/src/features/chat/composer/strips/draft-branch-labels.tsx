import type { WorktreeEntry } from '@/lib/api/git';
import { worktreeFolder, type DraftEnvironment } from './draft-environment';

export function TriggerLabel({ env, branch }: { env: DraftEnvironment; branch: string | null | undefined }) {
  switch (env.kind) {
    case 'temporary':
      return 'Temporary';
    case 'new-worktree':
      return (
        <>
          New worktree <span className="font-medium text-foreground">{env.branchName}</span>{' '}
          <span className="text-muted-foreground">from</span>{' '}
          <span className="font-medium text-foreground">{env.base}</span>
        </>
      );
    case 'worktree':
      return (
        <>
          {env.branch} <span className="text-muted-foreground">worktree</span>
        </>
      );
    case 'local':
      return (
        <>
          Your folder
          {branch && (
            <>
              {' · '}
              <span className="font-medium text-foreground">{branch}</span>
            </>
          )}
        </>
      );
  }
}

/** A detached worktree has no branch: its folder is the only name it has. */
export function worktreeNames({ branch, path }: WorktreeEntry): { name: string | null; label: string; title: string } {
  if (branch) {
    const name = branch.replace('refs/heads/', '');
    return { name, label: name, title: name };
  }
  const folder = worktreeFolder(path) ?? path;
  return { name: null, label: `${folder} (detached)`, title: folder };
}
