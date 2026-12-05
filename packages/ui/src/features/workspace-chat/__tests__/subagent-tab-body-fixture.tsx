export const state = {
  cached: { call: null, list: [] } as { call: Call | null; list: ThreadMessage[] },
};

import {
  bash,
  failed,
  assistant as turnAssistant,
  TurnFixture,
  user,
} from '@/features/chat/messages/turn/__tests__/fixtures';
import { restoreConversations } from '@/store/conversation-tabs-persist';
/**
 * SubagentTabBody — a sub-agent in a workspace tab (W8): title, kind, status,
 * Stop while live, brief, steps and result, read from the parent's transcript.
 */
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { onSurfaceIntent } from '@/store/surface-intents';
import type { ThreadMessage } from '@assistant-ui/react';
import type { BackgroundTask, HistoryAroundResult, HistoryPageResult } from '@qlan-ro/mainframe-types';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

interface Call {
  toolName?: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  messages?: Partial<ThreadMessage>[];
  providerMetadata?: { mainframe: { acpStatus?: string; subagentFact?: { status: string } } };
}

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
    call: null as Call | null,
    running: false,
    runState: undefined as string | undefined,
    permissions: {} as Record<string, { request: { toolUseId: string } }>,
    tasks: [] as Partial<BackgroundTask>[],
    /** Whether the daemon answers the task list, refuses it, or hasn't answered yet. */
    listing: 'answered' as 'answered' | 'refused' | 'pending',
    hasMore: false,
    adapterId: 'claude',
    /** A new object per background event, as the reducer's. */
    backgroundTasks: undefined as object | undefined,
    list: vi.fn(),
    stop: vi.fn(async () => undefined),
  },
}));

vi.mock('@assistant-ui/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@assistant-ui/react')>();
  return {
    ...actual,
    // The chat column's thread, which is another chat's.
    useAuiState: (select: (s: unknown) => unknown) =>
      world.call?.messages?.some((step) => step.role === 'user')
        ? actual.useAuiState(select)
        : select({
            thread: {},
            threads: {
              threadItems: [
                { id: 'column', custom: { projectId: 'p1', worktreePath: '/wt/column' } },
                { id: 'parent', custom: { projectId: 'p1', worktreePath: '/wt/parent' } },
              ],
            },
          }),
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
  stopBackgroundTask: (chatId: string, taskId: string) => {
    (world.stop as (...args: string[]) => Promise<void>)(chatId, taskId);
    return Promise.resolve();
  },
}));
vi.mock('@/features/chat/runtime/use-chat-thread-runtime', () => ({
  useControllerState: () => ({
    loadState: { type: 'ready' },
    runState: { type: world.runState ?? (world.running ? 'running' : 'idle') },
    historyWindow: { hasMore: world.hasMore },
    run: null,
    interactions: { permissions: world.permissions },
    backgroundTasks: world.backgroundTasks,
    chatConfig: { adapterId: world.adapterId },
  }),
  CHAT_ATTACHMENT_ADAPTER: {},
}));
vi.mock('@/features/chat/runtime/use-native-thread-messages', () => ({
  useNativeThreadMessages: () => messages(),
}));
vi.mock('@/features/chat/messages/turn/AgentSteps', async (original) => {
  const { AgentSteps } = await original<typeof import('@/features/chat/messages/turn/AgentSteps')>();
  return {
    AgentSteps: (props: React.ComponentProps<typeof AgentSteps>) =>
      props.messages.some((step) => step.role === 'user') ? (
        <AgentSteps {...props} />
      ) : (
        <StubSteps messages={props.messages} />
      ),
  };
});

function StubSteps({ messages: steps }: { messages: readonly TranscriptMessage[] }) {
  const { openFile } = useOpenFile();
  return (
    <button type="button" data-testid="steps" data-chat={useChatId()} onClick={() => openFile('src/step.ts')}>
      {steps.map((step) => step.id).join(',')}
    </button>
  );
}

const assistant = (id: string, content: ThreadMessage['content']) =>
  ({
    id,
    role: 'assistant',
    content,
    status: { type: 'complete', reason: 'stop' },
    metadata: { custom: {} },
  }) as unknown as ThreadMessage;

/** Identity-stable per call, like the projector. */
function messages(): ThreadMessage[] {
  if (state.cached.call !== world.call) {
    const part = world.call && { type: 'tool-call', toolCallId: 'call-1', toolName: 'Task', ...world.call };
    state.cached = {
      call: world.call,
      list: part ? [assistant('m-1', [part as never])] : [],
    };
  }
  return state.cached.list;
}

import { HistoricalAgentSteps } from '@/features/chat/messages/turn/HistoricalAgentSteps';
import {
  historyKey,
  loadSubagentPage,
  useSubagentHistoryStore,
} from '@/features/chat/messages/turn/subagent-history-store';
import { useChatId, useOpenFile } from '@/features/chat/tools/chat-tool-context';
import { resetStops } from '@/features/session-panel/use-stop';
import { shortcutAction, useShortcutAction } from '@/features/shortcuts/action-store';
import { __resetSideChatRegistryForTests, registerSideChat } from '@/features/side-chat/side-chat-ids';
import { WorkspaceTabPill } from '@/layout/WorkspaceTabPill';
import { useLayoutStore } from '@/store/layout';
import type { RunPane, RunTab } from '@/store/run-pane';
import { useMountedConversations } from '../mounted-conversations';
import { SubagentTabBody } from '../SubagentTabBody';

const body = (active = true, chatId = 'parent') => (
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
async function show(call: Call | null, active = true, chatId = 'parent') {
  world.call = call;
  const view = render(body(active, chatId));
  await act(async () => undefined);
  return view;
}

const ARGS = {
  subagent_type: 'code-reviewer',
  model: 'sonnet',
  run_in_background: false,
  description: 'Review the diff',
  prompt: 'Look for **races**.',
};
const RECEIPT = 'Async agent launched successfully.\nagentId: a1';
const STATUS = 'workspace-agent-status-call-1';
const RESULT = 'workspace-agent-result-call-1';
const REPORT = 'workspace-agent-report-call-1';
const STOP = 'workspace-agent-stop-call-1';
/** What the header reads, or null. */
const status = () => screen.queryByTestId(STATUS)?.textContent ?? null;
const bg = (overrides: Partial<BackgroundTask> = {}): Partial<BackgroundTask> => ({
  id: 'bg-1',
  toolUseId: 'call-1',
  status: 'running',
  startedAt: 1,
  ...overrides,
});
/** A background event reaches the open tab. */
async function event(view: { rerender: (ui: React.ReactElement) => void }) {
  world.backgroundTasks = {};
  view.rerender(body());
  await act(async () => undefined);
}
const step = (id: string, toolCallId: string) =>
  ({
    id,
    role: 'assistant',
    content: [{ type: 'tool-call', toolCallId, toolName: 'Bash' }],
  }) as unknown as ThreadMessage;

beforeEach(() => {
  resetStops();
  Object.assign(world, {
    call: null,
    running: false,
    runState: undefined,
    permissions: {},
    tasks: [],
    listing: 'answered',
    hasMore: false,
    adapterId: 'claude',
    backgroundTasks: undefined,
  });
  world.stop.mockClear();
  world.list.mockClear();
  __resetSideChatRegistryForTests();
  controller.loadEarlierLive.mockClear().mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

export {
  ARGS,
  bash,
  bg,
  body,
  ConnectionStatusProvider,
  controller,
  event,
  failed,
  HistoricalAgentSteps,
  historyKey,
  loadSubagentPage,
  onSurfaceIntent,
  RECEIPT,
  registerSideChat,
  REPORT,
  restoreConversations,
  RESULT,
  RunPane,
  RunTab,
  shortcutAction,
  show,
  status,
  step,
  STOP,
  SubagentTabBody,
  ThreadMessage,
  TooltipProvider,
  turnAssistant,
  TurnFixture,
  useActiveBasesStore,
  useLayoutStore,
  useMountedConversations,
  user,
  useShortcutAction,
  useSubagentHistoryStore,
  WorkspaceTabPill,
  world,
};
