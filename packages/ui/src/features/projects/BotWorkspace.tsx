import { useRef, useState, type ReactNode } from 'react';
import { Bot, Lock, Sparkles, Users } from 'lucide-react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectBots } from '@/lib/api/project-bots';
import { ConsultReceipt, type Consult } from './ConsultReceipt';
import { BotMentionProvider } from '@/features/chat/composer/bot-mentions';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useProjects } from '../sessions/use-projects';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useBotDirectory } from './bot-directory';
import { useCloudAccount } from '../cloud/account';
import { MyWork } from '../my-work/MyWork';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { ProjectOverview } from './ProjectOverview';

interface Props {
  children: ReactNode;
  conversation: string;
}

function Coordinator({ children, projectId, bots }: { children: ReactNode; projectId: string; bots: ProjectBot[] }) {
  const port = useDaemonPort();
  const [last, setLast] = useState<Consult>();
  const retry = useRef<{ id: string; botId: string; question: string } | null>(null);
  async function consult(botId: string, question: string) {
    const selected = bots.find((b) => b.id === botId);
    if (!selected) throw new Error('Choose an available bot.');
    const worker = getActiveDaemon().id;
    const pending = retry.current;
    const id = pending?.botId === botId && pending.question === question ? pending.id : crypto.randomUUID();
    retry.current = { id, botId, question };
    const fresh = await projectBots.list(port, projectId);
    const target = fresh.bots.find((b) => b.id === botId);
    if (
      worker !== getActiveDaemon().id ||
      !target ||
      target.coordinator ||
      target.shared !== selected.shared ||
      target.name !== selected.name
    )
      throw new Error('Choose the bot again.');
    const { chatId } = await projectBots.consult(port, projectId, botId, id, question);
    if (worker !== getActiveDaemon().id) return;
    setLast({ name: selected.name, question, chatId });
    retry.current = null;
  }
  return (
    <BotMentionProvider bots={bots} onConsult={consult}>
      {last && <ConsultReceipt consult={last} />}
      {children}
    </BotMentionProvider>
  );
}

function BotTitle({ bot }: { bot: ProjectBot }) {
  const Icon = bot.coordinator ? Sparkles : Bot;
  const Audience = bot.shared ? Users : Lock;
  const worker = getActiveDaemon();
  return (
    <header className="flex items-center gap-2 border-b border-border px-4 py-3">
      <Icon className="size-4" />
      <h2 className="truncate text-sm font-medium">{bot.name}</h2>
      <span className="flex items-center gap-1 text-meta text-muted-foreground">
        <Audience className="size-3" />
        {bot.shared ? 'Shared' : 'Private'} · {worker.kind === 'local' ? 'This Mac' : worker.label}
      </span>
    </header>
  );
}

function ProjectConversation({ projectId, conversation, children }: Props & { projectId: string }) {
  const accountId = useCloudAccount((s) => s.account?.profile.id ?? null);
  const { data } = useBotDirectory(projectId);
  const { projects } = useProjects();
  const bot = data?.bots.find((b) => b.chatId === conversation);
  const project = projects.find((p) => p.id === projectId);
  if (projectId === MY_WORK && bot?.coordinator)
    return (
      <MyWork accountId={accountId} assignments={[]} openAssignment={() => undefined}>
        <BotThreadName value={bot.name}>
          <div data-bot-thread className="flex min-h-0 flex-1 flex-col">
            {children}
          </div>
        </BotThreadName>
      </MyWork>
    );
  if (!data || !bot || !project) return children;
  return (
    <div data-testid="bot-workspace" className="flex min-h-0 min-w-0 flex-1">
      {bot.coordinator && <ProjectOverview key={projectId} project={project} directory={data} />}
      <section
        aria-label={`Conversation with ${bot.name}`}
        data-bot-thread
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <BotTitle bot={bot} />
        <BotThreadName value={bot.name}>
          {bot.coordinator ? (
            <Coordinator key={conversation} projectId={projectId} bots={data.bots.filter((b) => !b.coordinator)}>
              {children}
            </Coordinator>
          ) : (
            children
          )}
        </BotThreadName>
      </section>
    </div>
  );
}

export function BotWorkspace({ conversation, children }: Props) {
  const projectId = useChatExtrasSelector((extras) => {
    const chat = extras?.state.chatConfig;
    if (chat?.id !== conversation) return;
    return chat.noProject ? MY_WORK : chat.projectId;
  });
  if (!projectId) return children;
  return (
    <ProjectConversation projectId={projectId} conversation={conversation}>
      {children}
    </ProjectConversation>
  );
}
