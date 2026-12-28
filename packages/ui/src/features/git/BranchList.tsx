import { StateRow } from '@/features/shared/StateRow';
import { useState } from 'react';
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

/** The remote branches nobody has here yet, such as "12 more on origin. Search to find them." */
function onRemotesOnly(remote: string[], local: BranchInfo[]): string | null {
  const here = new Set(local.flatMap(({ name, tracking }) => [name, tracking]));
  const rest = remote.filter((name) => !here.has(name) && !here.has(name.slice(name.indexOf('/') + 1)));
  if (!rest.length) return null;
  const remotes = new Set(rest.map((name) => name.slice(0, name.indexOf('/'))));
  const place = remotes.size === 1 ? [...remotes][0] : 'remotes';
  return `${rest.length} more on ${place}. Search to find ${rest.length === 1 ? 'it' : 'them'}.`;
}

function found({ local, remote, currentBranch, search }: BranchListProps) {
  const needle = search.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const branches = local
    .filter((b) => matches(b.name))
    .sort(
      (a, b) =>
        Number(b.name === currentBranch) - Number(a.name === currentBranch) ||
        (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0),
    );
  return { branches, remotes: needle ? remote.filter(matches) : [] };
}

/** The branch that Enter takes: the one of that name, or else the first found. */
export function pickedBranch(props: BranchListProps): string | undefined {
  const typed = props.search.trim();
  if (!typed) return undefined;
  const { branches, remotes } = found(props);
  const names = [...branches.map(({ name }) => name), ...remotes];
  return names.includes(typed) ? typed : names[0];
}

export function BranchList({ picked, ...props }: BranchListProps & { picked?: string }) {
  const { local, remote, currentBranch, search, actions } = props;
  const [now] = useState(Date.now);
  const { branches, remotes } = found(props);
  const more = search.trim() ? null : onRemotesOnly(remote, local);
  return (
    <div data-testid="git-branch-list">
      {branches.map((branch) => (
        <BranchRow
          key={branch.name}
          branch={branch}
          isCurrent={branch.name === currentBranch}
          picked={branch.name === picked}
          now={now}
          actions={actions}
        />
      ))}
      {remotes.map((name) => (
        <BranchRow
          key={'remote:' + name}
          branch={{ name, current: false }}
          isCurrent={false}
          isRemote
          picked={name === picked}
          now={now}
          actions={actions}
        />
      ))}
      {more && <p className="px-3 py-2 pl-8.5 text-xs text-muted-foreground">{more}</p>}
      {!branches.length && !remotes.length && (
        <div className="px-3">
          <StateRow state="empty" message="No matching branches" />
        </div>
      )}
    </div>
  );
}
