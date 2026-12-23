import { Settings2 } from 'lucide-react';
import { useSidebar } from '@/components/ui/sidebar';
import { ShowSidebar } from '@/layout/TitleBar';
import { TitleBarButton } from '@/layout/TitleBarButton';
import { SidebarLeftGlyph } from '@/layout/surface-icons';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useProjectSettings } from '@/features/projects/project-settings-store';
import { SessionPanelToggle } from '@/features/session-panel/SessionPanelToggle';
import { useHasSessionDetails } from '@/features/session-panel/use-has-session-details';
import { SessionActions } from '@/features/session-actions/SessionActions';
import { PageHeaderTools } from '@/features/projects/page/PageHeaderTools';
import { ConversationTitleButton } from './ConversationTitleButton';
import { useConversationTitle } from './use-conversation-title';

function HideSidebar() {
  const { open, setOpen } = useSidebar();
  if (!open) return null;
  const chord = chordHint('sessions.toggle-sidebar');
  return (
    <TitleBarButton
      testId="hide-sidebar-button"
      label="Hide sidebar"
      hint={chord == null ? undefined : `Hide sidebar\u00a0\u00a0${chord}`}
      onClick={() => setOpen(false)}
    >
      <SidebarLeftGlyph size={16} />
    </TitleBarButton>
  );
}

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
      <ShowSidebar />
      <HideSidebar />
      <div className="flex min-w-0 flex-1">
        <ConversationTitleButton title={title} />
      </div>
      <div className="flex max-w-1/2 min-w-0 items-center gap-1 empty:hidden @max-[26rem]/trailing:max-w-1/3">
        <SessionActions />
      </div>
      {title.kind === 'project' && title.projectId && <ProjectSettingsButton projectId={title.projectId} />}
      {details && <SessionPanelToggle columnId="main" testId="session-panel-toggle" tourAnchor infoIcon />}
      <PageHeaderTools />
    </header>
  );
}
