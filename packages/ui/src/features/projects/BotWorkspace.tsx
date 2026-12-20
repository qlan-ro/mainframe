import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Bot, Lock, Sparkles, Users } from 'lucide-react';
import type { ConsultDraft, FileReference, ProjectBot } from '@qlan-ro/mainframe-types';
import { BotThreadName } from '../chat/messages/bot-thread-context';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectBots } from '@/lib/api/project-bots';
import { Button } from '@/components/ui/button';
import { ConsultReceipt, consultKey, type ConsultRow } from './ConsultReceipt';
import { ConsultReturn } from './ConsultReturn';
import { useSharedConsults } from './use-shared-consults';
import { HandoffProposals } from './HandoffProposals';
import { sendRemoteConsult } from './placement/remote-consult';
import { isMacBuild } from './placement/mac-build';
import { useMacBuild } from './placement/use-mac-build';
import { remoteMentionId, useConsults, useRemoteSpecialists } from './use-home-consults';
import { BotMentionProvider, ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { checkReferenceDestination } from '@/features/chat/file-reference/destination';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useProjects } from '../sessions/use-projects';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useBotDirectory } from './bot-directory';
import { PersonalWork } from '../cloud/SharedWork';
import { PersonalHandoffs } from '../my-work/handoffs/PersonalHandoffs';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { ProjectOverview } from './ProjectOverview';

interface Props {
  children: ReactNode;
  conversation: string;
}

type Coord = Props & { projectId: string; bots: ProjectBot[]; coordinator: string };

function useLocalConsult(
  { projectId, bots, conversation }: Omit<Coord, 'children' | 'coordinator'>,
  sent: (row: ConsultRow) => void,
) {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const pending = useRef<{ id: string; key: string } | null>(null);
  async function loadDrafts() {
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    const drafts = await projectBots.consultDrafts(port, projectId, conversation);
    if (worker !== getActiveDaemon()) throw new Error('Worker changed.');
    return drafts.filter((d) => d.projectId === projectId);
  }
  async function consult(botId: string, question: string, draft?: ConsultDraft, file?: FileReference) {
    const bot = bots.find((b) => b.id === botId);
    if (!bot || bot.shared || worker !== getActiveDaemon() || (draft && draft.projectId !== projectId))
      throw new Error('Choose an available private bot and draft.');
    const fresh = await projectBots.list(port, projectId);
    const target = fresh.bots.find((b) => b.id === botId);
    if (worker !== getActiveDaemon() || !target || target.coordinator || target.shared || target.name !== bot.name)
      throw new Error('Choose the bot again.');
    if (file) await checkReferenceDestination(worker.id);
    const key = JSON.stringify([botId, question, draft, file]);
    const requestId = pending.current?.key === key ? pending.current.id : crypto.randomUUID();
    pending.current = { id: requestId, key };
    const { chatId } = await projectBots.consult(port, projectId, botId, {
      requestId,
      homeChatId: conversation,
      question,
      draft,
      fileReference: file,
    });
    if (worker !== getActiveDaemon()) return;
    sent({ botId, name: bot.name, question, chatId });
    pending.current = null;
  }
  return { consult, loadDrafts };
}

function Coordinator({ children, ...props }: Coord) {
  const worker = getActiveDaemon();
  const port = useDaemonPort();
  const home = { workerId: worker.id, projectId: props.projectId, chatId: props.conversation };
  const { history: privateHistory, add, failed, unavailable, retry } = useConsults(port, home);
  const remote = useRemoteSpecialists(home);
  const [selected, setSelected] = useState<string>();
  const shared = useSharedConsults(home, setSelected);
  const history = [...privateHistory, ...shared.history];
  const current = history.find((c) => consultKey(c) === selected) ?? history[0];
  const sent = (row: ConsultRow) => {
    add(row);
    setSelected(consultKey(row));
  };
  const local = useLocalConsult(props, sent);
  const mentions = useMemo(
    () => [...props.bots, ...remote.mentions, ...shared.mentions],
    [props.bots, remote.mentions, shared.mentions],
  );
  const build = useMacBuild(home);
  async function consult(botId: string, question: string, draft?: ConsultDraft, file?: FileReference) {
    const placed = remote.bots.find((b) => remoteMentionId(b) === botId);
    if (!placed) return local.consult(botId, question, draft, file);
    if (file) throw new ConsultRefused('A file reference goes only to a bot on this worker.');
    const row =
      !draft && isMacBuild(home, placed, question)
        ? await build.send(placed, question)
        : await sendRemoteConsult(home, placed, question, draft);
    if (worker === getActiveDaemon()) sent(row);
  }
  return (
    <BotMentionProvider
      bots={mentions}
      scope={{ workerId: worker.id, projectId: props.projectId }}
      onConsult={consult}
      onSharedConsult={shared.send}
      fileReferences
      loadDrafts={local.loadDrafts}
      choice={build.panel}
      cancelReview={build.cancel}
      sending={build.sending}
    >
      <div className="max-h-[40%] shrink-0 overflow-y-auto">
        {failed && (
          <Button data-testid="consult-reload" variant="ghost" onClick={retry}>
            Couldn’t load consults. Try again
          </Button>
        )}
        {unavailable.length > 0 && (
          <Button data-testid="remote-consult-reload" variant="ghost" onClick={retry}>
            Consults on {unavailable.join(', ')} are unavailable. Try again
          </Button>
        )}
        <HandoffProposals port={port} home={home} coordinator={props.coordinator} started={sent} />
        {current && (
          <ConsultReceipt key={consultKey(current)} consult={current} history={history} select={setSelected} />
        )}
      </div>
      {children}
    </BotMentionProvider>
  );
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
  if (!data || !bot || !project) return children;
  return (
    <div data-testid="bot-workspace" className="flex min-h-0 min-w-0 flex-1">
      {bot.coordinator && <ProjectOverview key={projectId} project={project} directory={data} />}
      <section
        aria-label={`Conversation with ${bot.name}`}
        data-bot-thread
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <BotTitle bot={bot} projectName={project.name} />
        <BotThreadName value={bot.name}>
          {bot.coordinator ? (
            <Coordinator
              key={JSON.stringify([getActiveDaemon().id, projectId, conversation])}
              conversation={conversation}
              projectId={projectId}
              coordinator={bot.name}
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
