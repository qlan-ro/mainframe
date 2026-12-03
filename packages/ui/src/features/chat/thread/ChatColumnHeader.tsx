import { SessionTabs } from '@/features/session-tabs/SessionTabs';
import { ShowSidebar } from '@/layout/TitleBar';
import { TitleBarActions } from '@/layout/TitleBarActions';
import { SessionPanelToggle } from '@/features/session-panel/SessionPanelToggle';
import { SideChatToggle } from '@/features/side-chat/SideChatToggle';
import { ChatHeaderParentLink } from './ChatHeaderParentLink';

export function ChatColumnHeader({ actions }: { actions?: boolean }) {
  return (
    <header
      data-testid="chat-header"
      data-drag-region
      className="@container/trailing flex h-12 shrink-0 items-center gap-1 border-b border-(--pane-line) px-1"
    >
      <ShowSidebar />
      <div className="min-w-0 flex-1 overflow-hidden">
        <SessionTabs />
      </div>
      <ChatHeaderParentLink />
      <SideChatToggle />
      <SessionPanelToggle columnId="main" testId="session-panel-toggle" tourAnchor />
      {actions && <TitleBarActions />}
    </header>
  );
}
