/** What surrounds SubagentTabBody: the parent chat's state, window, task list and saved history, as each test sets them. */
import type { ThreadMessage } from '@assistant-ui/react';
import type { BackgroundTask, HistoryAroundResult, HistoryPageResult, SessionUpdate } from '@qlan-ro/mainframe-types';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

const { controller, world } = vi.hoisted(() => ({
  controller: {
    load: vi.fn(async () => undefined),
    loadEarlierLive: vi.fn(async () => true),
    historyGeneration: 0,
    subagentHistory: {
      page: vi.fn(async (): Promise<HistoryPageResult> => ({ hasMore: false, updates: [] })),
      /** Null: a daemon that cannot answer `history_around`, so the tab pages the parent as before. */
      around: vi.fn(async (): Promise<HistoryAroundResult | null> => null),
    },
    isHistoryContext: vi.fn(() => false),
    subscribeLive: vi.fn(() => vi.fn()),
    holdActive: vi.fn(() => vi.fn()),
  },
  world: {
    /** The parent's controller state, and its loaded window. */
    state: {} as Record<string, unknown>,
    messages: [] as unknown[],
    tasks: [] as Partial<BackgroundTask>[],
    /** Whether the daemon answers the task list, refuses it, or hasn't answered yet. */
    listing: 'answered' as 'answered' | 'refused' | 'pending',
    list: vi.fn(),
    stop: vi.fn(async (..._args: string[]) => undefined),
    /** Draws the steps as the app does, inside a real thread. */
    realSteps: false,
  },
}));

vi.mock('@assistant-ui/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@assistant-ui/react')>();
  // The chat column's thread, which is another chat's.
  const threadItems = ['column', 'parent'].map((id) => ({
    id,
    custom: { projectId: 'p1', worktreePath: `/wt/${id}` },
  }));
  return {
    ...actual,
    useAuiState: (select: (s: unknown) => unknown) =>
      world.realSteps ? actual.useAuiState(select) : select({ thread: {}, threads: { threadItems } }),
  };
});
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p1', path: '/proj' }] }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => controller },
}));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: async (chatId: string) => {
    world.list(chatId);
    if (world.listing === 'refused') throw new Error('daemon is away');
    if (world.listing === 'pending') await new Promise(() => undefined);
    return world.tasks;
  },
  stopBackgroundTask: (...args: string[]) => world.stop(...args),
}));
vi.mock('@/lib/daemon/acp-clients', () => import('@/features/session-panel/__tests__/task-stop-kit'));
vi.mock('@/features/chat/runtime/use-chat-thread-runtime', () => ({
  useControllerState: () => world.state,
  CHAT_ATTACHMENT_ADAPTER: {},
}));
vi.mock('@/features/chat/runtime/use-native-thread-messages', () => ({
  useNativeThreadMessages: () => world.messages,
}));
vi.mock('@/features/chat/messages/turn/AgentSteps', async (original) => {
  const { AgentSteps } = await original<typeof import('@/features/chat/messages/turn/AgentSteps')>();
  return {
    AgentSteps: (props: React.ComponentProps<typeof AgentSteps>) =>
      world.realSteps ? <AgentSteps {...props} /> : <StubSteps messages={props.messages} />,
  };
});

/** Names the steps it is given, the prompt aside: their tool calls, or the message itself. */
function StubSteps({ messages }: { messages: readonly TranscriptMessage[] }) {
  const { openFile } = useOpenFile();
  const scroll = useTranscriptScroll();
  const named = messages.flatMap(({ id, role, content }) => {
    if (role === 'user') return [];
    const calls = content.flatMap((part) => (part.type === 'tool-call' ? [part.toolCallId] : []));
    return calls.length > 0 ? calls : [id];
  });
  return (
    <button
      type="button"
      data-testid="steps"
      data-chat={useChatId()}
      data-scroll={scroll?.owned ? `owned, following: ${scroll.isFollowing()}` : 'none'}
      onClick={() => openFile('src/step.ts')}
    >
      {named.join(',')}
    </button>
  );
}

import { TooltipProvider } from '@/components/ui/tooltip';
import { useSubagentHistoryStore } from '@/features/chat/messages/turn/subagent-history-store';
import { useTranscriptScroll } from '@/features/chat/thread/transcript-scroll-context';
import { useChatId, useOpenFile } from '@/features/chat/tools/chat-tool-context';
import { resetStops } from '@/features/session-panel/use-stop';
import { connectTaskStops, type TaskStopConnection } from '@/features/session-panel/__tests__/task-stop-kit';
import { __resetSideChatRegistryForTests } from '@/features/side-chat/side-chat-ids';
import { SubagentTabBody } from '../SubagentTabBody';

// The plain scroller hit-tests the reader's anchor when saved steps land; jsdom has no layout to hit.
document.elementFromPoint ??= () => null;

export { controller, world };
/** The parent's facade connection, which announced the agents of calls 1 and 2. */
export let facade: TaskStopConnection;

interface Call {
  toolName?: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  messages?: Partial<ThreadMessage>[];
  providerMetadata?: { mainframe: { acpStatus?: string; subagentFact?: { status: string } } };
}

export const ARGS = {
  subagent_type: 'code-reviewer',
  model: 'sonnet',
  run_in_background: false,
  description: 'Review the diff',
  prompt: 'Look for **races**.',
};
export const RESULT = 'workspace-agent-result-call-1';
export const REPORT = 'workspace-agent-report-call-1';
export const STOP = 'workspace-agent-stop-call-1';

export function set(over: Record<string, unknown>): void {
  world.state = { ...world.state, ...over };
}
/** The parent's window, holding the call. */
export const windowWith = (call: Call) => [
  {
    id: 'm-1',
    role: 'assistant',
    content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'Task', ...call }],
    status: { type: 'complete', reason: 'stop' },
    metadata: { custom: {} },
  },
];
export const step = (id: string, toolCallId: string) =>
  ({
    id,
    role: 'assistant',
    content: [{ type: 'tool-call', toolCallId, toolName: 'Bash' }],
  }) as unknown as ThreadMessage;
export const bg = (overrides: Partial<BackgroundTask> = {}): Partial<BackgroundTask> => ({
  id: 'bg-1',
  kind: 'agent',
  toolUseId: 'call-1',
  status: 'running',
  startedAt: Date.now(),
  ...overrides,
});
/** A page of saved history that holds one message. */
export const pageOf = (messageId: string): HistoryPageResult => ({
  hasMore: false,
  updates: [
    { sessionUpdate: 'agent_message', messageId, content: [{ type: 'text', text: messageId }] },
  ] as SessionUpdate[],
});

export const body = (active = true, chatId = 'parent') => (
  <TooltipProvider>
    <SubagentTabBody
      tabId="agent-tab"
      chatId={chatId}
      toolCallId="call-1"
      messageId="m-1"
      title="reviewer"
      active={active}
    />
  </TooltipProvider>
);
export const settle = () => act(async () => undefined);
/** The tab over a window that holds the call, or (null) over what `world` already says. */
export async function show(call: Call | null, active = true, chatId = 'parent') {
  if (call) world.messages = windowWith(call);
  const view = render(body(active, chatId));
  await settle();
  return view;
}
/** A background event reaches the open tab: a new object, as the reducer's. */
export async function event(view: { rerender: (ui: React.ReactElement) => void }) {
  set({ backgroundTasks: {} });
  view.rerender(body());
  await settle();
}
/** What the header reads, or null. */
export const status = () => screen.queryByTestId('workspace-agent-status-call-1')?.textContent ?? null;
export const steps = () => screen.queryByTestId('steps')?.textContent ?? null;

beforeEach(async () => {
  facade = await connectTaskStops();
  for (const call of ['call-1', 'call-2']) facade.agent('parent', call);
  resetStops();
  __resetSideChatRegistryForTests();
  useSubagentHistoryStore.setState({ entries: new Map() });
  Object.assign(world, { messages: [], tasks: [], listing: 'answered', realSteps: false });
  world.state = {
    loadState: { type: 'ready' },
    runState: { type: 'idle' },
    historyWindow: { hasMore: true },
    run: null,
    compacting: false,
    interactions: { permissions: {} },
    chatConfig: { adapterId: 'claude' },
  };
  world.stop.mockClear();
  world.list.mockClear();
  controller.historyGeneration = 0;
  controller.isHistoryContext.mockReturnValue(false);
  controller.loadEarlierLive.mockReset().mockResolvedValue(true);
  controller.subagentHistory.page.mockReset().mockResolvedValue({ hasMore: false, updates: [] });
  controller.subagentHistory.around.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});
