/** One delegated task's row in its parent's transcript, and the session list it reads. */
import { beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import type { TaskStatus } from '@qlan-ro/mainframe-types';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type { TaskResultMarker } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { TranscriptScopeProvider } from '../../messages/turn/transcript-scope';
import { auiState, entry, setSessions, switchToThread } from './fixtures';

const f = vi.hoisted(() => ({
  unarchive: vi.fn(async () => undefined),
  delivered: undefined as TaskResultMarker | undefined,
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: typeof auiState) => unknown) => sel(auiState),
  useAui: () => ({
    threads: {
      switchToThread,
      item: () => ({ unarchive: f.unarchive }),
      getState: () => ({ mainThreadId: auiState.threadListItem?.id, threadItems: auiState.threads.threadItems }),
    },
  }),
}));
vi.mock('../use-task-result', () => ({ useTaskResult: () => f.delivered }));
vi.mock('../../messages/turn/AgentSteps', () => ({
  AgentSteps: (props: { prompt?: string; result?: string; outcome: string; messages: TranscriptMessage[] }) => (
    <div data-testid="steps">
      {[props.outcome, props.prompt, props.result].join('|')}
      {props.messages.flatMap((message) => message.content.map((part) => (part.type === 'text' ? part.text : '')))}
    </div>
  ),
}));
vi.mock('../TaskChatSteps', async (original) => {
  const { TaskChatSteps } = await original<typeof import('../TaskChatSteps')>();
  return {
    RunningTaskPreview: ({ chatId }: { chatId: string }) => <div data-testid="running-preview">{chatId}</div>,
    TaskChatSteps: (props: React.ComponentProps<typeof TaskChatSteps>) =>
      props.fullTranscript ? (
        <TaskChatSteps {...props} />
      ) : (
        <div data-testid="steps">{[props.chatId, props.taskId, props.outcome, props.result].join('|')}</div>
      ),
  };
});
vi.mock('../use-task-chat', async () => {
  const { createChatThreadState } = await import('@qlan-ro/mainframe-client-core/controller/chat-thread-state');
  return {
    useTaskChat: (chatId: string, expanded: boolean) => ({
      messages: chatId === 'kid' && expanded ? [{ content: [{ type: 'text', text: 'Child transcript loaded.' }] }] : [],
      hiddenCount: 0,
      loadState: { type: 'ready' },
      pendingToolIds: new Set(),
      state: createChatThreadState(chatId),
      world: { runs: false, tasks: null, live: false },
    }),
  };
});
vi.mock('@/features/chat/thread/ChatThread', () => ({ ChatThread: () => null }));
vi.mock('@/features/chat/thread/ChatSelectionToolbar', () => ({ ChatSelectionToolbar: () => null }));
vi.mock('@/features/workspace-chat/use-conversation-thread', () => ({ useConversationThread: () => ({}) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/runtime/use-chat-controller', async () => {
  const { createChatThreadState } = await import('@qlan-ro/mainframe-client-core/controller/chat-thread-state');
  const state = createChatThreadState('kid');
  return { useChatController: () => ({ getState: () => state, subscribeState: () => () => undefined }) };
});
vi.mock('@/features/workspace-chat/DraftKeeper', () => ({ DraftKeeper: () => null }));
vi.mock('@/features/workspace-chat/OwnFiles', () => ({
  OwnFiles: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/features/side-chat/SideChatToggle', () => ({ SideChatToggle: () => null }));
vi.mock('@/features/chat/thread/ChatHeaderParentLink', () => ({ ChatHeaderParentLink: () => null }));
vi.mock('@/features/side-chat/use-side-chat-tab', () => ({ useSideChatTab: () => undefined }));

import { useLayoutStore } from '@/store/layout';
import { DelegateRow } from '../DelegateRow';

export const ARGS = { task: 'Review the diff for races', role: 'review' };
export const returned = (over: object = {}) =>
  JSON.stringify({ taskId: 'task_kid', childChatId: 'kid', title: 'Task: Review', status: 'running', ...over });
export const delivered = (status: TaskStatus, body: string) =>
  ({ taskId: 'task_kid', chatId: 'kid', status, body }) as TaskResultMarker;

let rows = 0;
let key = '';
export function row(
  props: Partial<Pick<ToolPart, 'toolName' | 'args' | 'result' | 'isError' | 'timing'>> = { result: returned() },
  live = true,
) {
  const part = {
    type: 'tool-call',
    toolCallId: 'tu-1',
    toolName: 'mcp__mainframe__delegate_task',
    args: ARGS,
    argsText: JSON.stringify(ARGS),
    status: { type: 'complete' },
    ...props,
  } as unknown as ToolPart;
  const unit: TurnUnit = { key, messageId: 'm', index: 0, part };
  return (
    <TooltipProvider>
      <TranscriptScopeProvider value={{ rootThreadId: 'parent', ancestors: [], pendingToolIds: new Set(), live }}>
        <DelegateRow unit={unit} part={part} />
      </TranscriptScopeProvider>
    </TooltipProvider>
  );
}

export const LISTED = { taskId: 'task_kid', role: 'review' } as const;
export const listed = (status: TaskStatus, over: Partial<SessionCustom> = {}): Partial<SessionCustom> => ({
  parentChatId: 'parent',
  delegation: { ...LISTED, status },
  ...over,
});
/** The session list: the parent, and the child as `custom` says, if it is listed. */
export function list(custom?: Partial<SessionCustom>, status: 'regular' | 'archived' = 'regular') {
  setSessions(entry('parent'), custom ? [{ ...entry('kid', custom, 'Race review'), status }] : []);
}
export const card = () => screen.getByTestId('chat-tool-delegate-task-card');
export const toggle = () => screen.getByTestId('chat-tool-delegate-task-card-toggle');
export const openButton = () => screen.getByTestId('chat-tool-delegate-task-open-task_kid');
export const workspaceTabs = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs) ?? [];

beforeEach(() => {
  key = `row-${++rows}`;
  f.delivered = undefined;
  vi.clearAllMocks();
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'parent',
  });
});

export { f };
