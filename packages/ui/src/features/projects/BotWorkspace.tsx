import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bot, Lock, Sparkles, Users } from 'lucide-react';
import type { ConsultDraft, HomeConsult, ProjectBot } from '@qlan-ro/mainframe-types';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectBots } from '@/lib/api/project-bots';
import { Button } from '@/components/ui/button';
import { ConsultReceipt } from './ConsultReceipt';
import { BotMentionProvider } from '@/features/chat/composer/bot-mentions';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useProjects } from '../sessions/use-projects';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useBotDirectory } from './bot-directory';
import { PersonalWork } from '../cloud/SharedWork';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { ProjectOverview } from './ProjectOverview';

interface Props {
  children: ReactNode;
  conversation: string;
}

function useConsults(port: number, project: string, home: string) {
  const [history, setHistory] = useState<HomeConsult[]>([]);
  const [failed, setFailed] = useState(false);
  const [refresh, reload] = useState(0);
  useEffect(() => {
    let active = true;
    const worker = getActiveDaemon();
    void projectBots.consults(port, project, home).then(
      (rows) => {
        if (!active || worker !== getActiveDaemon()) return;
        setHistory((current) => [...current.filter((c) => !rows.some((row) => row.chatId === c.chatId)), ...rows]);
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [port, project, home, refresh]);
  function add(row: HomeConsult) {
    setHistory((current) => [row, ...current.filter((c) => c.chatId !== row.chatId)]);
  }
  return { history, add, failed, retry: () => reload((n) => n + 1) };
}

function Coordinator({ children, projectId, bots, conversation }: Props & { projectId: string; bots: ProjectBot[] }) {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const { history, add, failed, retry } = useConsults(port, projectId, conversation);
  const [selected, setSelected] = useState<string>();
  const pending = useRef<{ id: string; key: string } | null>(null);
  const current = history.find((c) => c.chatId === selected) ?? history[0];
  async function loadDrafts() {
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    const drafts = await projectBots.consultDrafts(port, projectId, conversation);
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    return drafts.filter((d) => d.projectId === projectId);
  }
  async function consult(botId: string, question: string, draft?: ConsultDraft) {
    const bot = bots.find((b) => b.id === botId);
    if (!bot || bot.shared || worker !== getActiveDaemon() || (draft && draft.projectId !== projectId))
      throw new Error('Choose an available private bot and draft.');
    const fresh = await projectBots.list(port, projectId);
    const target = fresh.bots.find((b) => b.id === botId);
    if (worker !== getActiveDaemon() || !target || target.coordinator || target.shared || target.name !== bot.name)
      throw new Error('Choose the bot again.');
    const key = JSON.stringify([botId, question, draft]);
    const requestId = pending.current?.key === key ? pending.current.id : crypto.randomUUID();
    pending.current = { id: requestId, key };
    const { chatId } = await projectBots.consult(port, projectId, botId, {
      requestId,
      homeChatId: conversation,
      question,
      draft,
    });
    if (worker !== getActiveDaemon()) return;
    add({ botId, name: bot.name, question, chatId });
    setSelected(chatId);
    pending.current = null;
  }
  return (
    <BotMentionProvider bots={bots} onConsult={consult} loadDrafts={loadDrafts}>
      {failed && (
        <Button data-testid="consult-reload" variant="ghost" onClick={retry}>
          Couldn’t load consults. Try again
        </Button>
      )}
      {current && <ConsultReceipt key={current.chatId} consult={current} history={history} select={setSelected} />}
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
  const { data } = useBotDirectory(projectId);
  const { projects } = useProjects();
  const bot = data?.bots.find((b) => b.chatId === conversation);
  const project = projects.find((p) => p.id === projectId);
  if (projectId === MY_WORK && bot?.coordinator)
    return (
      <PersonalWork>
        <BotThreadName value={bot.name}>
          <div data-bot-thread className="flex min-h-0 flex-1 flex-col">
            {children}
          </div>
        </BotThreadName>
      </PersonalWork>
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
            <Coordinator
              key={JSON.stringify([getActiveDaemon().id, projectId, conversation])}
              conversation={conversation}
              projectId={projectId}
              bots={data.bots.filter((b) => !b.coordinator)}
            >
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
