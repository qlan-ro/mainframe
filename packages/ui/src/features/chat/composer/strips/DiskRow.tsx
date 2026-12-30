/** The worker's disk is nearly full: what is left, and what old worktrees take. */
import { TriangleAlertIcon } from 'lucide-react';
import { canGo, roundDiskSize, sizeOf } from '@/features/disk/disk-size';
import { openFreeUpSpace, useFreeUpSpace } from '@/features/disk/free-up-space';
import type { LowDisk } from '@/features/disk/use-low-disk';
import { useWorktreeSpace } from '@/features/disk/use-worktree-space';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { StopAction, StopRow } from './StopRow';

/** Less than this is as good as nothing: a build or a commit needs more. */
const FULL = 200_000_000;

export function DiskRow(disk: LowDisk) {
  const freed = useFreeUpSpace((s) => s.freed);
  return <Row key={freed} {...disk} />;
}

function Row({ port, freeBytes }: LowDisk) {
  const { worktrees } = useWorktreeSpace(port);
  const old = sizeOf(canGo(worktrees ?? []));
  const { label } = getActiveDaemon();
  const left = freeBytes < FULL ? 'The disk is full' : `${roundDiskSize(freeBytes)} left on ${workerInSentence(label)}`;
  return (
    <StopRow
      testId="composer-disk"
      icon={TriangleAlertIcon}
      warning
      line={old > 0 ? `${left}. Old worktrees take ${roundDiskSize(old)}` : left}
    >
      {worktrees?.length !== 0 && (
        <StopAction testId="composer-disk-free-up" busy={false} onClick={() => openFreeUpSpace(port)}>
          Free up space…
        </StopAction>
      )}
    </StopRow>
  );
}
