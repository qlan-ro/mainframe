import { Button } from '@/components/ui/button';
import { SettingRow } from '@/features/settings/panes/shared/SettingRow';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { count, roundDiskSize, sizeOf } from './disk-size';
import { openFreeUpSpace, useFreeUpSpace } from './free-up-space';
import { useWorktreeSpace } from './use-worktree-space';

export const SPACE_KEYWORDS = 'space on this Mac disk storage free up space worktrees clean up delete';

function Space({ port, name }: { port: number; name: string }) {
  const { worktrees, failed } = useWorktreeSpace(port);
  const line = failed
    ? 'Couldn’t read the worktrees'
    : !worktrees
      ? 'Reading the worktrees…'
      : worktrees.length === 0
        ? 'No worktrees'
        : `${count(worktrees.length, 'worktree')}, ${roundDiskSize(sizeOf(worktrees))}`;
  return (
    <SettingRow label={`Space on ${name}`} description={<span role="status">{line}</span>} keywords={SPACE_KEYWORDS}>
      <Button
        variant="outline"
        data-testid="settings-free-up-space"
        disabledReason={worktrees?.length === 0 ? 'There are no worktrees' : undefined}
        onClick={() => openFreeUpSpace(port)}
      >
        Free up space…
      </Button>
    </SettingRow>
  );
}

export function WorktreeSpaceRow({ port }: { port: number }) {
  const freed = useFreeUpSpace((s) => s.freed);
  return <Space key={freed} port={port} name={workerInSentence(getActiveDaemon().label)} />;
}
