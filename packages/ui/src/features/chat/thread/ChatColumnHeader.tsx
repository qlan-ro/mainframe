import { Settings2 } from 'lucide-react';
import { SidebarToggle } from '@/layout/TitleBar';
import { TitleBarButton } from '@/layout/TitleBarButton';
import { useProjectSettings } from '@/features/projects/project-settings-store';
import { SessionPanelToggle } from '@/features/session-panel/SessionPanelToggle';
import { useHasSessionDetails } from '@/features/session-panel/use-has-session-details';
import { SessionActions } from '@/features/session-actions/SessionActions';
import { ConversationTitleButton } from './ConversationTitleButton';
import { useConversationTitle } from './use-conversation-title';

function ProjectSettingsButton({ projectId }: { projectId: string }) {
  const open = useProjectSettings((s) => s.open);
  return (
    <TitleBarButton testId="chat-header-project-settings" label="Project settings" onClick={() => open(projectId)}>
      <Settings2 />
    </TitleBarButton>
  );
}

export function ChatColumnHeader() {
  const title = useConversationTitle();
  const details = useHasSessionDetails(title.chatId);
  return (
    <header
      data-testid="chat-header"
      data-drag-region
      className="@container/trailing flex h-12 shrink-0 items-center gap-1 border-b border-(--pane-line) px-1"
    >
      <SidebarToggle />
      <div className="flex min-w-0 flex-1">
        <ConversationTitleButton title={title} />
      </div>
      <div className="flex max-w-1/2 min-w-0 items-center gap-1 empty:hidden @max-[26rem]/trailing:max-w-1/3">
        <SessionActions />
      </div>
      {title.kind === 'project' && title.projectId && <ProjectSettingsButton projectId={title.projectId} />}
      {details && <SessionPanelToggle columnId="main" testId="session-panel-toggle" tourAnchor infoIcon />}
    </header>
  );
}
