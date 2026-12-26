import { Brain, Settings2, UserRound, UsersRound } from 'lucide-react';
import { SidebarToggle } from '@/layout/TitleBar';
import { TitleBarButton } from '@/layout/TitleBarButton';
import { cloudConfigured } from '@/features/cloud/account';
import { useProjectPeople } from '@/features/cloud/use-project-people';
import { useDirectBot } from '@/features/projects/bot-directory';
import { useProjectSettings } from '@/features/projects/project-settings-store';
import { useNoProjects } from '@/features/sessions/new-thread/use-no-projects';
import { SessionPanelToggle } from '@/features/session-panel/SessionPanelToggle';
import { useHasSessionDetails } from '@/features/session-panel/use-has-session-details';
import { SessionActions } from '@/features/session-actions/SessionActions';
import { PageHeaderTools } from '@/features/projects/page/PageHeaderTools';
import { useColumnGuest } from '@/features/sessions/new-thread/column-guest';
import { SessionTitle } from './SessionTitle';
import { ConversationTitleButton } from './ConversationTitleButton';
import { GuestHeaderSlot } from './GuestHeader';
import { useConversationTitle } from './use-conversation-title';

function audience(names: string[]) {
  if (names.length > 3) return `${names.length} people`;
  return names.join(', ');
}

function ShareButton({ projectId }: { projectId: string }) {
  const open = useProjectSettings((s) => s.open);
  const people = useProjectPeople(projectId);
  if (!people && !cloudConfigured()) return null;
  const label = people?.role === 'member' ? 'Project members' : 'Share project';
  const who = people ? audience(people.names) : 'Only you';
  return (
    <TitleBarButton
      testId="chat-header-share-project"
      label={label}
      hint={who && `${label} · ${who}`}
      onClick={() => open(projectId, 'members')}
    >
      {people ? <UsersRound /> : <UserRound />}
    </TitleBarButton>
  );
}

/** A project page's own controls: who is in it, its coordinator, and its settings. */
function ProjectTools({ projectId, chatId }: { projectId: string; chatId?: string }) {
  const { open, openCoordinator } = useProjectSettings();
  const coordinator = useDirectBot(chatId);
  return (
    <>
      <ShareButton projectId={projectId} />
      {coordinator && (
        <TitleBarButton
          testId="chat-header-coordinator-settings"
          label={`${coordinator.name} memory and settings`}
          onClick={() => openCoordinator(projectId)}
        >
          <Brain />
        </TitleBarButton>
      )}
      <TitleBarButton testId="chat-header-project-settings" label="Project settings" onClick={() => open(projectId)}>
        <Settings2 />
      </TitleBarButton>
    </>
  );
}

function BotSettings({ projectId, chatId }: { projectId: string; chatId?: string }) {
  const bot = useDirectBot(chatId);
  const show = useProjectSettings((s) => s.showBot);
  if (!bot) return null;
  return (
    <TitleBarButton
      testId="chat-header-bot-settings"
      label={bot.name + ' memory and settings'}
      onClick={() => show(projectId, 'own:' + bot.id)}
    >
      <Brain />
    </TitleBarButton>
  );
}

function SessionHeader() {
  const title = useConversationTitle();
  const noProjects = useNoProjects();
  const details = useHasSessionDetails(title.chatId) && (title.chatId || title.projectId || !noProjects);
  return (
    <>
      <div className="flex min-w-0 flex-1">
        {title.kind === 'session' && title.chatId ? (
          <SessionTitle key={title.chatId} title={title} />
        ) : (
          <ConversationTitleButton title={title} />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1 empty:hidden">
        <SessionActions collapse={title.kind === 'session'} />
      </div>
      {title.kind === 'project' && title.projectId && (
        <ProjectTools projectId={title.projectId} chatId={title.chatId} />
      )}
      {title.kind === 'bot' && title.projectId && <BotSettings projectId={title.projectId} chatId={title.chatId} />}
      {details && <SessionPanelToggle columnId="main" testId="session-panel-toggle" tourAnchor infoIcon />}
      <PageHeaderTools />
    </>
  );
}

export function ChatColumnHeader() {
  const hasGuest = useColumnGuest() != null;
  return (
    <header
      data-testid="chat-header"
      data-drag-region
      className="flex h-12 shrink-0 items-center gap-1 border-b border-(--pane-line) px-1"
    >
      <SidebarToggle />
      {/* Measured without the sidebar's controls, which grow when it is hidden. */}
      <div className="@container/trailing flex min-w-0 flex-1 items-center gap-1">
        {hasGuest ? <GuestHeaderSlot /> : <SessionHeader />}
      </div>
    </header>
  );
}
