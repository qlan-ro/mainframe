import { useCallback, useState } from 'react';
import { InviteToProject } from '@/features/cloud/InviteToProject';
import { useOnceShared } from '@/features/projects/shared-copy';
import { useProjectsStore } from '@/store/projects';
import { SurfaceRail } from '@/layout/SurfaceRail';
import { Settings2, UserRound, UsersRound } from 'lucide-react';
import { SidebarToggle } from '@/layout/TitleBar';
import { TitleBarButton } from '@/layout/TitleBarButton';
import { cloudConfigured } from '@/features/cloud/account';
import { useProjectPeople } from '@/features/cloud/use-project-people';
import { useDirectBot } from '@/features/projects/bot-directory';
import { useProjectSettings } from '@/features/projects/project-settings-store';
import { SessionActions } from '@/features/session-actions/SessionActions';
import { Separator } from '@/components/ui/separator';
import { BotMenu } from '@/features/projects/page/BotMenu';
import { OverviewToggle } from '@/features/projects/page/PageHeaderTools';
import { useColumnGuest } from '@/features/sessions/new-thread/column-guest';
import { cn } from '@/lib/utils';
import { SessionTitle } from './SessionTitle';
import { ConversationTitleButton } from './ConversationTitleButton';
import { GuestHeaderSlot } from './GuestHeader';
import { useConversationTitle, type ConversationTitle } from './use-conversation-title';
import type { ProjectBot } from '@qlan-ro/mainframe-types';

function audience(names: string[]) {
  if (names.length > 3) return `${names.length} people`;
  return names.join(', ');
}

function ShareButton({ projectId }: { projectId: string }) {
  const open = useProjectSettings((s) => s.open);
  const people = useProjectPeople(projectId);
  const shared = useOnceShared(projectId);
  const name = useProjectsStore((s) => s.projects.find((p) => p.id === projectId)?.name);
  const [inviting, invite] = useState(false);
  const close = useCallback(() => invite(false), []);
  if (!people && !cloudConfigured()) return null;
  const label = people?.role === 'member' ? 'Project members' : 'Share project';
  const who = people ? audience(people.names) : 'Only you';
  return (
    <>
      <TitleBarButton
        testId="chat-header-share-project"
        label={label}
        hint={who && `${label} · ${who}`}
        onClick={() => (shared ? open(projectId, 'members') : invite(true))}
      >
        {people ? <UsersRound /> : <UserRound />}
      </TitleBarButton>
      {inviting && name && <InviteToProject local={{ id: projectId, name }} close={close} />}
    </>
  );
}

function ProjectTools({ projectId }: { projectId: string }) {
  const open = useProjectSettings((s) => s.open);
  return (
    <>
      <ShareButton projectId={projectId} />
      <TitleBarButton testId="chat-header-project-settings" label="Project settings" onClick={() => open(projectId)}>
        <Settings2 />
      </TitleBarButton>
    </>
  );
}

/** One header over the Overview and the chat of Home or a project. */
function PageHeader({ title, bot }: { title: ConversationTitle; bot: ProjectBot }) {
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <ConversationTitleButton title={title} />
        <OverviewToggle />
      </div>
      <BotMenu bot={bot} projectId={title.projectId} />
      <Separator orientation="vertical" className="mx-1 h-4! self-center!" />
      {title.projectId && <ProjectTools projectId={title.projectId} />}
      <SessionActions />
    </>
  );
}

/** `project / name`: the project switches the conversation, the name is the bot's own menu. */
function SessionHeader({ title, bot }: { title: ConversationTitle; bot?: ProjectBot }) {
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center">
        {title.kind === 'session' && title.chatId ? (
          <SessionTitle key={title.chatId} title={title} />
        ) : (
          <ConversationTitleButton title={title} nameElsewhere={bot !== undefined} />
        )}
        {bot && <BotMenu bot={bot} projectId={title.projectId} />}
      </div>
      <div className="flex shrink-0 items-center gap-1 empty:hidden">
        <SessionActions collapse={title.kind === 'session'} />
      </div>
    </>
  );
}

function OpenConversationHeader() {
  const title = useConversationTitle();
  const bot = useDirectBot(title.chatId);
  return bot?.coordinator ? <PageHeader title={title} bot={bot} /> : <SessionHeader title={title} bot={bot} />;
}

export function ChatColumnHeader({ className }: { className?: string }) {
  const hasGuest = useColumnGuest() != null;
  return (
    <header
      data-testid="chat-header"
      data-drag-region
      className={cn('flex h-12 shrink-0 items-center gap-1 border-b border-(--pane-line) px-1', className)}
    >
      <SidebarToggle />
      {/* Measured without the sidebar's controls, which grow when it is hidden. */}
      <div className="@container/trailing flex min-w-0 flex-1 items-center gap-1">
        {hasGuest ? <GuestHeaderSlot /> : <OpenConversationHeader />}
        <SurfaceRail />
      </div>
    </header>
  );
}
