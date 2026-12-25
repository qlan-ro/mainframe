import type { BranchInfo } from '@qlan-ro/mainframe-types';
import type { BranchRowActions } from './BranchSubmenu';
import { BranchRow } from './BranchRow';

export interface BranchListProps {
  local: BranchInfo[];
  remote: string[];
  currentBranch: string;
  search: string;
  actions: BranchRowActions;
}

export function BranchList({ local, remote, currentBranch, search, actions }: BranchListProps) {
  const needle = search.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const branches = local
    .filter((b) => matches(b.name))
    .sort(
      (a, b) =>
        Number(b.name === currentBranch) - Number(a.name === currentBranch) ||
        (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0),
    );
  const remotes = needle ? remote.filter(matches) : [];
  return (
    <div data-testid="git-branch-list">
      {branches.map((branch) => (
        <BranchRow key={branch.name} branch={branch} isCurrent={branch.name === currentBranch} actions={actions} />
      ))}
      {remotes.map((name) => (
        <BranchRow
          key={'remote:' + name}
          branch={{ name, current: false }}
          isCurrent={false}
          isRemote
          actions={actions}
        />
      ))}
      {!branches.length && !remotes.length && (
        <div className="px-3 py-2 text-sm text-muted-foreground">No matching branches</div>
      )}
    </div>
  );
}
