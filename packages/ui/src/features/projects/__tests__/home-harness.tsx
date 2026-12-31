import { stamp, stamped } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { afterEach, beforeEach, vi } from 'vitest';
import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useBotMentions } from '@/features/chat/composer/bot-mentions';
import { usePageSplit } from '@/store/page-split';
import { useDirectBot } from '../bot-directory';
import { BotMenu } from '../page/BotMenu';
import { OverviewToggle } from '../page/PageHeaderTools';
import { BotExchangeSlots } from '@/features/chat/messages/BotExchanges';
import { resetBotDirectories } from '../bot-directory';
import { BotWorkspace } from '../BotWorkspace';

const fake = vi.hoisted(() => ({
  chat: 'home',
  project: 'p',
  tasks: vi.fn(),
  attached: new Set<string>(),
  open: vi.fn(),
  openOn: vi.fn(),
  askedBy: undefined as string | undefined,
  threads: [] as { id: string; title: string }[],
  consults: vi.fn(),
  list: vi.fn(),
  drafts: vi.fn(),
  consult: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  folders: vi.fn(),
  handoffs: vi.fn(),
  decideHandoff: vi.fn(),
  cancel: vi.fn(),
  running: new Set<string>(),
  brokeOff: new Set<string>(),
  personalHandoffs: { list: vi.fn(), send: vi.fn() },
  bound: vi.fn(),
  access: vi.fn(),
}));
vi.mock('@/features/chat/composer/config-toolbar/use-config-menu', () => ({
  useConfigMenu: () => ({ menu: null, tuning: {}, mode: 'default', unattended: {} }),
}));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: fake }));
vi.mock('@/lib/api/assistant-handoffs', () => ({ assistantHandoffs: fake.personalHandoffs }));
vi.mock('../../cloud/workspace', async (original) => ({
  ...(await original<typeof import('../../cloud/workspace')>()),
  hasLocalBinding: fake.bound,
  projectAccess: fake.access,
}));
vi.mock('@/lib/api/artifacts', () => ({
  listArtifactDrafts: fake.drafts,
}));
vi.mock('@/lib/api/todos', async (original) => ({
  ...(await original<typeof import('@/lib/api/todos')>()),
  listTodos: fake.tasks,
}));
vi.mock('../../sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ chatId: fake.chat, projectId: fake.project, noProject: fake.chat.startsWith('scratch') }),
}));
vi.mock('@/lib/api/projects', () => ({ getProjectFolders: fake.folders }));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => fake.chat }));
vi.mock('@/features/chat/view-model/message-data', () => ({ useThreadMessages: () => [] }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtras: () => undefined,
  isRunningFromState: (state: { chatId: string }) => fake.running.has(state.chatId),
  useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
    select({
      state: {
        chatId: fake.chat,
        chatConfig: {
          id: fake.chat,
          projectId: fake.project,
          noProject: fake.chat.startsWith('scratch'),
          askedByChatId: fake.askedBy,
        },
      },
    }),
}));
vi.mock('../../sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: fake.project, name: 'Northwind', path: '/studio/northwind', kind: 'path' }] }),
}));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => fake.threads }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads: {} }),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: fake.open, openSessionOn: fake.openOn }));
vi.mock('@/features/sessions/runtime/use-chat-controller', () => ({
  useChatController: (id: string) => {
    const state = {
      ...createChatThreadState(id),
      loadState: { type: 'ready' },
      messages: [
        {
          id: 'q',
          role: 'user',
          content: 'Internal prompt with attached content',
          metadata: { custom: { mainframe: stamped([stamp(id, 'prompt')]) } },
        },
        fake.brokeOff.has(id)
          ? {
              id: 'e',
              role: 'assistant',
              content: 'It exited.',
              metadata: { custom: { mainframe: { errorText: 'It exited.' } } },
            }
          : {
              id: 'a',
              role: 'assistant',
              content: `Answer in ${id}`,
              metadata: { custom: { mainframe: stamped([stamp(id, 'answer')]) } },
            },
      ],
    };
    return {
      getState: () => state,
      subscribeState: () => () => {},
      subscribeLive: () => () => {},
      load: async () => {},
      cancel: async () => fake.cancel(id),
      holdActive: () => {
        fake.attached.add(id);
        return () => fake.attached.delete(id);
      },
    };
  },
}));

const bot: ProjectBot = {
  id: 'finch',
  chatId: 'specialist',
  name: 'Finch',
  coordinator: false,
  instructions: '',
  adapterId: 'codex',
  model: null,
  shared: false,
  personal: false,
  skills: [],
  delegation: 'ask',
  memory: '',
  removedAt: null,
};
const directory: BotDirectory = {
  revision: 3,
  projectInstructions: 'Team',
  myInstructions: 'Private',
  bots: [{ ...bot, id: 'coordinator', chatId: 'home', name: 'Coordinator', coordinator: true }, bot],
  removed: [],
  coordinatorRevision: 0,
};
function Child() {
  const context = useBotMentions();
  const target = context?.bots[0]?.id === 'p' ? 'p' : 'finch';
  return context ? (
    <>
      {context.choice}
      <button onClick={() => void context.onConsult(target, 'Which date?').catch(() => undefined)}>
        Ask {context.bots.map((b) => b.name).join(',')}
      </button>
    </>
  ) : (
    <span>Ordinary chat</span>
  );
}
function Header() {
  const bot = useDirectBot(fake.chat);
  if (!bot?.coordinator) return null;
  return (
    <>
      <OverviewToggle />
      <BotMenu bot={bot} projectId={fake.chat.startsWith('scratch') ? undefined : fake.project} />
    </>
  );
}
function app() {
  return (
    <DaemonPortProvider port={42231}>
      <Header />
      <BotWorkspace conversation={fake.chat}>
        <BotExchangeSlots>
          <Child />
        </BotExchangeSlots>
        <textarea aria-label="Message" />
      </BotWorkspace>
    </DaemonPortProvider>
  );
}
beforeEach(() => {
  fake.chat = 'home';
  fake.project = 'p';
  fake.askedBy = undefined;
  fake.threads = [];
  fake.tasks.mockResolvedValue([]);
  fake.drafts.mockResolvedValue([{ id: 'draft', projectId: 'p', title: 'Private brief' }]);
  fake.consults.mockResolvedValue([]);
  fake.handoffs.mockResolvedValue([]);
  fake.list.mockResolvedValue(directory);
  fake.folders.mockResolvedValue([]);
  fake.personalHandoffs.list.mockResolvedValue([]);
});
afterEach(() => {
  vi.resetAllMocks();
  fake.running.clear();
  fake.brokeOff.clear();
  resetBotDirectories();
  usePageSplit.setState({ fits: true, open: false });
});

export { app, bot, directory, fake };
