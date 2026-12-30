/** The session's entries over a live task list: whose request it is, and when the list is read again. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ThreadMessage } from '@assistant-ui/react';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

const data = vi.hoisted(() => ({
  state: undefined as ChatThreadState | undefined,
  permissions: {} as Record<string, { request: { toolUseId: string } }>,
  messages: [] as ThreadMessage[],
  items: [] as unknown[],
  list: vi.fn(),
}));
vi.mock('@assistant-ui/react', () => ({ useAuiState: () => data.messages }));
vi.mock('@/features/chat/runtime/chat-extras', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/chat/runtime/chat-extras')>()),
  useChatExtras: () => ({ state: data.state, permissions: data.permissions }),
}));
vi.mock('@/features/chat/orchestration/use-session-items', async (original) => ({
  ...(await original<object>()),
  useSessionItems: () => data.items,
}));
vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: data.list }));
const { useActivityEntries } = await import('../use-activity-entries');

const agent = (id: string, toolUseId: string) =>
  ({ id, kind: 'agent', toolUseId, description: id, startedAt: 1, status: 'running' }) as BackgroundTask;
const message = (id: string, content: unknown[]) =>
  ({ id, role: 'assistant', createdAt: new Date(0), content }) as unknown as ThreadMessage;
const call = (toolCallId: string, ...inner: unknown[]) => ({
  type: 'tool-call',
  toolName: 'Task',
  toolCallId,
  args: {},
  messages: inner.length > 0 ? [message(`in-${toolCallId}`, inner)] : undefined,
});
/** Renders the hook and lets its first refresh land. */
async function mount() {
  const view = renderHook(useActivityEntries);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  data.state = { ...createChatThreadState('parent'), chatConfig: { adapterId: 'codex' } } as ChatThreadState;
  data.permissions = {};
  data.items = [];
  data.messages = [message('m-1', [call('task-1', call('bash-1')), call('task-2', call('bash-2'))])];
  data.list.mockReset().mockResolvedValue([agent('a-1', 'task-1'), agent('a-2', 'task-2')]);
});
afterEach(() => void vi.useRealTimers());

it('marks only the agent whose own tool call waits on you, under the session’s provider', async () => {
  const view = await mount();
  const states = (toolUseId?: string) => {
    data.permissions = toolUseId ? { r1: { request: { toolUseId } } } : {};
    view.rerender();
    return Object.fromEntries(view.result.current.entries.map((entry) => [entry.id, entry.state]));
  };
  expect(states('bash-2')).toEqual({ 'task:a-1': 'running', 'task:a-2': 'needs-you' });
  // The session's own call, not an agent's.
  expect(states('main-bash')).toEqual({ 'task:a-1': 'running', 'task:a-2': 'running' });
  expect(states()).toEqual({ 'task:a-1': 'running', 'task:a-2': 'running' });
  // It decides what can be stopped.
  expect(view.result.current.adapterId).toBe('codex');
});

it('shares one refresh per chat and stops polling when idle', async () => {
  const first = await mount();
  const second = await mount();
  expect(data.list).toHaveBeenCalledTimes(1);
  data.list.mockResolvedValue([]);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(first.result.current.entries).toHaveLength(0);
  expect(second.result.current.entries).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(15000));
  expect(data.list).toHaveBeenCalledTimes(2);
});

it('builds the entries once for the panel and the strip while the answer streams', async () => {
  const delegation = { taskId: 't', role: 'worker', status: 'running' };
  data.items = [{ id: 'child', custom: { parentChatId: 'parent', delegation, updatedAt: 1 } }];
  const views = [await mount(), await mount()];
  data.messages = [...data.messages, message('m-2', [{ type: 'text', text: 'Streaming' }])];
  for (const view of views) view.rerender();
  const [panel, strip] = views.map((view) => view.result.current.entries);
  expect(panel!.map(({ id }) => id).sort()).toEqual(['delegated:t', 'task:a-1', 'task:a-2']);
  expect(strip).toBe(panel);

  data.permissions = { r1: { request: { toolUseId: 'bash-2' } } };
  for (const view of views) view.rerender();
  expect(views[1]!.result.current.entries.find(({ id }) => id === 'task:a-2')?.state).toBe('needs-you');
});

it('keeps a live command visible and retries when a refresh fails', async () => {
  data.list.mockResolvedValueOnce([]);
  const view = await mount();
  expect(view.result.current.entries).toHaveLength(0);

  // A JSON-RPC rejection is a plain object.
  data.list.mockRejectedValueOnce({ code: -32000, message: 'request timed out' }).mockResolvedValue([]);
  const command = { id: 'quiet', kind: 'bash', description: 'Quiet command', startedAt: 1 } as const;
  data.state = { ...createChatThreadState('parent'), backgroundTasks: { quiet: command } };
  await act(async () => view.rerender());
  expect(view.result.current.loadError).toBe('request timed out');
  expect(view.result.current.entries).toMatchObject([{ id: 'task:quiet', state: 'running' }]);

  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(data.list).toHaveBeenCalledTimes(3);
  expect(view.result.current.loadError).toBeNull();
  expect(view.result.current.entries).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(10000));
  expect(data.list).toHaveBeenCalledTimes(3);
});

it('knows nothing until the first read answers, and reads again when asked after a failure', async () => {
  data.list.mockRejectedValueOnce(new Error('offline'));
  const view = renderHook(useActivityEntries);
  expect(view.result.current).toMatchObject({ known: false, loadError: null });
  await act(async () => {});
  expect(view.result.current).toMatchObject({ known: false, loadError: 'offline' });
  act(() => view.result.current.retry());
  expect(view.result.current.loadError).toBeNull();
  await act(async () => {});
  expect(view.result.current).toMatchObject({ known: true, loadError: null });
  expect(data.list).toHaveBeenCalledTimes(2);
});

it('replaces a stalled activity read and ignores the older response', async () => {
  let finish!: (tasks: BackgroundTask[]) => void;
  data.list
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce([]);
  const view = await mount();
  await act(async () => view.result.current.retry());
  expect(view.result.current.known).toBe(true);
  await act(async () => finish([agent('old', 'task-1')]));
  expect(view.result.current.entries).toEqual([]);
});

it('ends what the agent scheduled once the chat moved', async () => {
  const cron = {
    ...call('cron-1'),
    toolName: 'CronCreate',
    args: { prompt: 'Check CI', cron: '0 9 * * *' },
    result: '{}',
  };
  data.messages = [message('m-1', [cron])];
  data.list.mockResolvedValue([]);
  const view = await mount();
  expect(view.result.current.entries).toMatchObject([{ state: 'scheduled' }]);
  data.items = [{ id: 'local-1', remoteId: 'parent', custom: { moved: { to: 'worker:s' } } }];
  view.rerender();
  expect(view.result.current.entries).toMatchObject([{ state: 'stopped', outcome: 'stopped when the session moved' }]);
});
