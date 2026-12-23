import { SessionTabs } from '@/features/session-tabs/SessionTabs';
import { ShowSidebar } from '@/layout/TitleBar';
import { SessionPanelToggle } from '@/features/session-panel/SessionPanelToggle';
import { SessionActions } from '@/features/session-actions/SessionActions';
import { PageHeaderTools } from '@/features/projects/page/PageHeaderTools';

export function ChatColumnHeader() {
  return (
    <>
      <header
        data-testid="chat-header"
        data-drag-region
        className="@container/trailing flex h-12 shrink-0 items-center gap-1 border-b border-(--pane-line) px-1"
      >
        <ShowSidebar />
        <div className="min-w-0 flex-1 overflow-hidden">
          <SessionTabs />
        </div>
        <SessionPanelToggle columnId="main" testId="session-panel-toggle" tourAnchor infoIcon />
        <PageHeaderTools />
      </header>
      <div className="flex items-center justify-end gap-1 px-1 empty:hidden">
        <SessionActions />
      </div>
    </>
  );
}
