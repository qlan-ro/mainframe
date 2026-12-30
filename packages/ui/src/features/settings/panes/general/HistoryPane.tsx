import { WorktreeSpaceRow } from '@/features/disk/WorktreeSpaceRow';
import { HistoryCleanup } from './HistoryCleanup';
import { HistoryReleaseSettings } from './HistoryReleaseSettings';
import { IdleCompactionSettings } from './IdleCompactionSettings';
import { WorktreeDirectorySettings } from './WorktreeDirectorySettings';
export function HistoryPane({ port }: { port: number }) {
  return (
    <div data-testid="settings-pane-history">
      <section className="flex flex-col gap-1 py-5 first:pt-0">
        <h3 className="text-label font-medium text-muted-foreground">Worktrees</h3>
        <WorktreeSpaceRow port={port} />
        <WorktreeDirectorySettings port={port} />
      </section>
      <section className="flex flex-col gap-1 py-5">
        <h3 className="text-label font-medium text-muted-foreground">Chats</h3>
        <IdleCompactionSettings port={port} />
        <HistoryReleaseSettings port={port} />
        <HistoryCleanup port={port} />
      </section>
    </div>
  );
}
