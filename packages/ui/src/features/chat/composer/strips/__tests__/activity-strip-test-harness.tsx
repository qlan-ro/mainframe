import { beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ActivityEntry } from '@/features/session-panel/activity-model';
import { useUiPrefs } from '@/store/ui-prefs';

export const threads = { getState: vi.fn() };
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ threads }),
  useAuiState: (select: (state: unknown) => unknown) => select({ thread: {} }),
}));
export const openTaskTab = vi.fn();
vi.mock('@/features/workspace-chat/open-session', () => ({ openTaskTab: (...a: unknown[]) => openTaskTab(...a) }));
export const openSubagentTab = vi.fn();
vi.mock('@/features/workspace-chat/conversation-tabs', () => ({
  openSubagentTab: (...a: unknown[]) => openSubagentTab(...a),
}));
export const jumpToActivitySource = vi.fn().mockResolvedValue('shown');
export const cancelActivityJump = vi.fn();
vi.mock('@/features/session-panel/activity-source', () => ({
  jumpToActivitySource: (...a: unknown[]) => jumpToActivitySource(...a),
  cancelActivityJump: () => cancelActivityJump(),
}));
const spies = vi.hoisted(() => ({
  cancelDelegatedTask: vi.fn().mockResolvedValue(undefined),
  stopBackgroundTask: vi.fn().mockResolvedValue(undefined),
  mfToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
export const { cancelDelegatedTask, stopBackgroundTask, mfToast } = spies;
vi.mock('@/lib/api/background-tasks', () => ({
  cancelDelegatedTask: spies.cancelDelegatedTask,
  stopBackgroundTask: spies.stopBackgroundTask,
}));
vi.mock('@/lib/toast', () => ({ mfToast: spies.mfToast }));
vi.mock('@/lib/daemon/acp-clients', () => import('@/features/session-panel/__tests__/task-stop-kit'));

export let mockActivity: {
  entries: ActivityEntry[];
  chatId: string | null;
  adapterId: string | undefined;
  now: number;
};
vi.mock('@/features/session-panel/use-activity-entries', () => ({ useActivityEntries: () => mockActivity }));

export const turnStalled = vi.fn(() => false);
vi.mock('../../../runtime/use-turn-stalled', () => ({ useTurnStalled: () => turnStalled() }));

export type Front = { entry: { requestId: string }; from: { matches: (e: ActivityEntry) => boolean } | null };
let mockGates: { front: Front | undefined; more: number; waitingCalls: ReadonlySet<string> };
vi.mock('../../../gates/use-gate-queue', () => ({ useGateQueue: () => mockGates }));

import { ActivityStrip } from '../ActivityStrip';
import { resetStops } from '@/features/session-panel/use-stop';
import { connectTaskStops, type TaskStopConnection } from '@/features/session-panel/__tests__/task-stop-kit';

export const NOW = 100_000;

export function entry(id: string, overrides: Partial<ActivityEntry> = {}): ActivityEntry {
  return {
    id,
    kind: 'subagent',
    title: `Title ${id}`,
    detail: '',
    state: 'running',
    startedAt: NOW - 5_000,
    ...overrides,
  };
}

export const renderStrip = () =>
  render(
    <TooltipProvider>
      <ActivityStrip />
    </TooltipProvider>,
  );
export const rowIds = () => screen.getAllByRole('listitem').map((el) => el.dataset.testid);
/** The chat's facade connection, which announced task `bg-1` as a call it can cancel. */
export let facade: TaskStopConnection;

beforeEach(async () => {
  facade = await connectTaskStops();
  facade.task('chat-1', 'bg-1', 'agent');
  resetStops();
  vi.clearAllMocks();
  turnStalled.mockReturnValue(false);
  localStorage.clear();
  useUiPrefs.setState({ activityStripCollapsed: false });
  mockActivity = { entries: [], chatId: 'chat-1', adapterId: 'claude', now: NOW };
  mockGates = { front: undefined, more: 0, waitingCalls: new Set() };
});

export function setGates(front: Front | undefined, waitingCalls: ReadonlySet<string> = new Set()) {
  mockGates = { front, more: 0, waitingCalls };
}
