import { useUiPrefs } from '@/store/ui-prefs';
/** ActivitySection over hand-made entries, with every boundary it reaches mocked. */
import { beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { BackgroundTask, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ActivityEntry } from '../activity-model';

const state = vi.hoisted(() => ({
  entries: [] as ActivityEntry[],
  adapterId: 'claude' as string | undefined,
  chatId: 'chat-1',
  known: true,
  loadError: null as string | null,
  retry: vi.fn(),
  history: undefined as { hasMore: boolean; loading: boolean } | undefined,
  run: undefined as ClaudeWorkflowRun | undefined,
  loadEarlier: vi.fn(),
  jump: vi.fn(),
  cancelJump: vi.fn(),
  focusRequest: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
  output: vi.fn(),
  threads: {},
  openTask: vi.fn(),
  openSubagent: vi.fn(),
  openWorkflowAgent: vi.fn(),
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
}));
export { state };
export const NOW = 600_000;

vi.mock('../use-activity-entries', () => ({
  useActivityEntries: () => ({
    entries: state.entries,
    chatId: state.chatId,
    adapterId: state.adapterId,
    now: 600_000,
    known: state.known,
    loadError: state.loadError,
    retry: state.retry,
  }),
}));
vi.mock('../activity-source', () => ({
  jumpToActivitySource: state.jump,
  cancelActivityJump: state.cancelJump,
  focusPendingRequest: state.focusRequest,
}));
vi.mock('@/lib/api/background-tasks', () => ({
  stopBackgroundTask: state.stop,
  cancelDelegatedTask: state.cancel,
  readBackgroundTaskOutput: state.output,
}));
vi.mock('@/lib/toast', () => ({ mfToast: state.toast }));
vi.mock('@/lib/daemon/acp-clients', () => import('./task-stop-kit'));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { historyWindow: state.history }, loadEarlier: state.loadEarlier }),
}));
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threads: state.threads }) }));
vi.mock('@/features/chat/workflow/use-workflow-run', () => ({
  useWorkflowRun: (taskId?: string) => (taskId === undefined ? undefined : state.run),
}));
vi.mock('@/features/workspace-chat/open-session', () => ({ openTaskTab: state.openTask }));
vi.mock('@/features/workspace-chat/conversation-tabs', () => ({ openSubagentTab: state.openSubagent }));
vi.mock('@/features/workspace-chat/workflow-agent-tabs', () => ({ openWorkflowAgentTab: state.openWorkflowAgent }));

import { ActivitySection } from '../ActivitySection';
import { usePanelControl } from '../panel-control-store';
import { resetStops } from '../use-stop';
import { connectTaskStops, type TaskStopConnection } from './task-stop-kit';

export const source = { messageId: 'message-1', toolCallId: 'call-1' };
export const task = { id: 'bg-1', toolUseId: 'call-1' } as BackgroundTask;
/** The chat's facade connection, on which the daemon announced `task` as a tool call it can cancel. */
export let stops: TaskStopConnection;
export const delegated = { taskId: 't-1', itemId: 'child' } as NonNullable<ActivityEntry['delegated']>;

export const row = (id: string, overrides: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id,
  kind: 'subagent',
  title: id,
  detail: 'explorer',
  state: 'running',
  startedAt: 300_000,
  ...overrides,
});

/** Renders the section; what it returns shows other entries in their place. */
export function renderSection(...entries: ActivityEntry[]) {
  const section = () => <ActivitySection columnId="main" />;
  state.entries = entries;
  const view = render(section(), { wrapper: TooltipProvider });
  return (...next: ActivityEntry[]) => {
    state.entries = next;
    view.rerender(section());
  };
}

export const rowOf = (id: string) => screen.getByTestId(`session-panel-activity-${id}`);
export const clickRow = (id: string) => fireEvent.click(rowOf(id));
export const earlier = () => screen.getByTestId('session-panel-activity-earlier');
export const button = (name: string) => screen.getByRole('button', { name });
export const floats = () => usePanelControl.getState().overlayOpen.main;

beforeEach(async () => {
  useUiPrefs.setState({ sessionPanelSections: { activity: true } });
  resetStops();
  vi.resetAllMocks();
  Object.assign(state, {
    adapterId: 'claude',
    chatId: 'chat-1',
    history: undefined,
    run: undefined,
    known: true,
    loadError: null,
  });
  state.jump.mockImplementation(async (_chatId: string, _source: unknown, onLocated: () => void) => {
    onLocated();
    return 'shown';
  });
  state.focusRequest.mockReturnValue(true);
  state.stop.mockResolvedValue(undefined);
  state.cancel.mockResolvedValue(undefined);
  usePanelControl.setState({ overlayOpen: { main: true } });
  stops = await connectTaskStops();
  stops.task('chat-1', task.id);
});
