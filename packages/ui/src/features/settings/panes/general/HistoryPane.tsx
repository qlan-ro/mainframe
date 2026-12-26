import { HistoryCleanup } from './HistoryCleanup';
import { HistoryReleaseSettings } from './HistoryReleaseSettings';
import { IdleCompactionSettings } from './IdleCompactionSettings';
import { WorktreeDirectorySettings } from './WorktreeDirectorySettings';
export function HistoryPane({ port }: { port: number }) {
  return (
    <div data-testid="settings-pane-history">
      {' '}
      <WorktreeDirectorySettings port={port} />
      <section className="flex flex-col gap-1 border-t border-border py-5">
        <h3 className="text-sm font-semibold text-foreground">Chats</h3>
        <IdleCompactionSettings port={port} />
        <HistoryReleaseSettings port={port} />
      </section>
      <HistoryCleanup port={port} />
    </div>
  );
}
