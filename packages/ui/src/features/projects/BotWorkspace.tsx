import type { ReactNode } from 'react';
import { Bot, Lock, Sparkles, Users } from 'lucide-react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import { PersonalWork } from '../cloud/SharedWork';
import { PersonalHandoffs } from '../my-work/handoffs/PersonalHandoffs';
import { useProjects } from '../sessions/use-projects';
import { useBotDirectory } from './bot-directory';
import { ConsultReturn } from './consults/ConsultReturn';
import { ConsultScope } from './consults/ConsultScope';
import { ProjectOverview } from './ProjectOverview';
import { WithProjectSettings } from './settings/WithProjectSettings';

interface Props {
  children: ReactNode;
  conversation: string;
}

function BotTitle({ bot, projectName }: { bot: ProjectBot; projectName: string }) {
  const Icon = bot.coordinator ? Sparkles : Bot;
  const Audience = bot.shared ? Users : Lock;
  const worker = getActiveDaemon();
  return (
    <header className="flex items-center gap-2 border-b border-border px-4 py-3">
      <Icon className="size-4" />
      <h2 className="truncate text-sm font-medium">
        {bot.name} {!bot.coordinator && <span className="font-normal text-muted-foreground">· {projectName}</span>}
      </h2>
      <span className="flex shrink-0 items-center gap-1 text-meta text-muted-foreground">
        <Audience className="size-3" />
        {bot.shared ? 'Shared' : 'Private'} · {worker.kind === 'local' ? 'This Mac' : worker.label}
      </span>
    </header>
  );
}

function ProjectConversation({ projectId, conversation, children }: Props & { projectId: string }) {
  const { data } = useBotDirectory(projectId);
  const { projects } = useProjects();
  const bot = data?.bots.find((b) => b.chatId === conversation);
  const project = projects.find((p) => p.id === projectId);
  if (projectId === MY_WORK && bot?.coordinator)
    return (
      <PersonalWork>
        <PersonalHandoffs key={JSON.stringify([getActiveDaemon().id, conversation])} conversation={conversation}>
          <BotThreadName value={bot.name}>
            <div data-bot-thread className="flex min-h-0 flex-1 flex-col">
              {children}
            </div>
          </BotThreadName>
        </PersonalHandoffs>
      </PersonalWork>
    );
  if (!bot)
    return (
      <ConsultScope projectId={projectId} conversation={conversation} directory={data}>
        {children}
      </ConsultScope>
    );
  if (!data || !project) return children;
  return (
    <WithProjectSettings project={project} home={bot.coordinator}>
      {bot.coordinator && <ProjectOverview key={projectId} project={project} directory={data} />}
      <section
        aria-label={`Conversation with ${bot.name}`}
        data-bot-thread
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <BotTitle bot={bot} projectName={project.name} />
        <BotThreadName value={bot.name}>
          <ConsultScope projectId={projectId} conversation={conversation} directory={data}>
            {children}
          </ConsultScope>
        </BotThreadName>
      </section>
    </WithProjectSettings>
  );
}

export function BotWorkspace({ conversation, children }: Props) {
  const projectId = useChatExtrasSelector((extras) => {
    const chat = extras?.state.chatConfig;
    if (chat?.id !== conversation) return;
    return chat.noProject ? MY_WORK : chat.projectId;
  });
  return (
    <>
      <ConsultReturn conversation={conversation} />
      {projectId ? (
        <ProjectConversation projectId={projectId} conversation={conversation}>
          {children}
        </ProjectConversation>
      ) : (
        children
      )}
    </>
  );
}
