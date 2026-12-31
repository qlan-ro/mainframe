import type { ReactNode } from 'react';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import { HomeOverview } from '../my-work/HomeOverview';
import { CoordinatorMentions } from '../my-work/coordinators/CoordinatorMentions';
import { useProjects } from '../sessions/use-projects';
import { useBotDirectory } from './bot-directory';
import { ConsultReturn } from './consults/ConsultReturn';
import { ConsultScope } from './consults/ConsultScope';
import { PageFrame } from './page/PageFrame';
import { ProjectOverview } from './ProjectOverview';
import { WithBotSettings, WithProjectSettings } from './settings/WithProjectSettings';

interface Props {
  children: ReactNode;
  conversation: string;
}

function BotThread({ name, testId, children }: { name: string; testId?: string; children: ReactNode }) {
  return (
    <section
      aria-label={`Chat with ${name}`}
      data-testid={testId}
      data-bot-thread
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <BotThreadName value={name}>{children}</BotThreadName>
    </section>
  );
}

function Home({ name, conversation, children }: Props & { name: string }) {
  return (
    <CoordinatorMentions key={JSON.stringify([getActiveDaemon().id, conversation])} conversation={conversation}>
      <BotThread name={name} testId="home">
        <PageFrame conversation={conversation} overview={<HomeOverview conversation={conversation} />}>
          {children}
        </PageFrame>
      </BotThread>
    </CoordinatorMentions>
  );
}

function ProjectConversation({ projectId, conversation, children }: Props & { projectId?: string }) {
  const { data } = useBotDirectory(projectId);
  const { projects } = useProjects();
  const bot = data?.bots.find((b) => b.chatId === conversation);
  const project = projects.find((p) => p.id === projectId);
  if (projectId === MY_WORK && bot?.coordinator)
    return (
      <Home name={bot.name} conversation={conversation}>
        {children}
      </Home>
    );
  if (projectId === MY_WORK && data && bot)
    return (
      <WithBotSettings bot={bot} directory={data}>
        <BotThread name={bot.name}>{children}</BotThread>
      </WithBotSettings>
    );
  if (!projectId || !data || !bot || !project) return children;
  return (
    <WithProjectSettings project={project}>
      <BotThread name={bot.name}>
        {bot.coordinator ? (
          <PageFrame
            conversation={conversation}
            overview={
              <ProjectOverview key={projectId} project={project} directory={data} conversation={conversation} />
            }
          >
            {children}
          </PageFrame>
        ) : (
          children
        )}
      </BotThread>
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
      <ConsultScope conversation={conversation}>
        <ProjectConversation projectId={projectId} conversation={conversation}>
          {children}
        </ProjectConversation>
      </ConsultScope>
    </>
  );
}
