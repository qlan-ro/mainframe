/** The composer Stop's agents and workflows: each stopped on its own over ACP, and counted once seen to stop. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { listBackgroundTasks, stopBackgroundTask } from '@/lib/api/background-tasks';
import { childOf, connectTaskStops, type TaskStopConnection } from '@/features/session-panel/__tests__/task-stop-kit';
import { stopAgentTasks } from '../stop-agent-tasks';

vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: vi.fn(), stopBackgroundTask: vi.fn() }));
vi.mock('@/lib/daemon/acp-clients', () => import('@/features/session-panel/__tests__/task-stop-kit'));

const CHAT = 'chat-1';
const listed = (id: string, over: Partial<BackgroundTask> = {}) =>
  ({ id, kind: 'agent', toolUseId: `call-${id}`, description: id, status: 'running', ...over }) as BackgroundTask;
const ownCancel = (id: string) => ({ method: 'session/cancel', params: { sessionId: childOf(CHAT, `call-${id}`) } });
const announce = (...ids: string[]) => ids.forEach((id) => facade.agent(CHAT, `call-${id}`));
let facade: TaskStopConnection;

beforeEach(async () => {
  vi.mocked(stopBackgroundTask).mockReset().mockResolvedValue(undefined);
  facade = await connectTaskStops();
});

it('stops each one it names on its own, and counts only those seen to stop', async () => {
  const agents = ['a', 'b', 'sibling'];
  vi.mocked(listBackgroundTasks).mockResolvedValue([
    ...agents.map((id) => listed(id)),
    listed('w', { kind: 'workflow' }),
  ]);
  announce(...agents);
  facade.task(CHAT, 'w');

  const stopping = stopAgentTasks('claude', CHAT, ['a', 'b', 'w'], false);
  await vi.waitFor(() => expect(facade.cancels()).toHaveLength(3));
  facade.answer();
  facade.taskEnd(CHAT, 'w');
  facade.agentIdle(CHAT, 'call-a');
  facade.agentIdle(CHAT, 'call-b', 'end_turn');

  await expect(stopping).resolves.toBe(2);
  expect(facade.cancels()).toEqual([
    ownCancel('a'),
    ownCancel('b'),
    { method: 'tool_call/cancel', params: { sessionId: CHAT, toolCallId: 'task:w' } },
  ]);
  expect(stopBackgroundTask).not.toHaveBeenCalled();
});

it.each<[string, () => void]>([
  ['it was never announced here', () => announce('b')],
  [
    'its child withdrew its stop',
    () => {
      announce('a', 'b');
      facade.update(CHAT, { sessionUpdate: 'subagent_update', sessionId: childOf(CHAT, 'call-a'), capabilities: null });
    },
  ],
  [
    'its child went idle',
    () => {
      announce('a', 'b');
      facade.agentIdle(CHAT, 'call-a', 'end_turn');
    },
  ],
])('refuses one it can no longer stop here, as when %s, and still stops the rest', async (_what, connection) => {
  vi.mocked(listBackgroundTasks).mockResolvedValue([listed('a'), listed('b')]);
  connection();

  const stopping = stopAgentTasks('claude', CHAT, ['a', 'b'], false);
  await vi.waitFor(() => expect(facade.cancels()).toEqual([ownCancel('b')]));
  facade.agentIdle(CHAT, 'call-b');
  await expect(stopping).rejects.toThrow('“a” can no longer be stopped here.');
  expect(stopBackgroundTask).not.toHaveBeenCalled();
});

it.each<[string, Partial<BackgroundTask>, boolean, number | string]>([
  ['leaves a foreground one to the turn’s own cancel', { foreground: true }, true, 0],
  ['stops a foreground one with no turn around it by the REST kill', { foreground: true }, false, 1],
  ['skips one that ended before the press', { status: 'completed' }, false, 0],
  [
    'refuses a recovered one',
    { recovered: true },
    false,
    'This work started before a restart, so it can’t be stopped here.',
  ],
])('%s', async (_what, over, turnRuns, outcome) => {
  vi.mocked(listBackgroundTasks).mockResolvedValue([listed('a', over)]);
  const stopping = stopAgentTasks('claude', CHAT, ['a'], turnRuns);
  if (typeof outcome === 'string') await expect(stopping).rejects.toThrow(outcome);
  else await expect(stopping).resolves.toBe(outcome);
  expect(vi.mocked(stopBackgroundTask).mock.calls).toEqual(outcome === 1 ? [[CHAT, 'a']] : []);
  expect(facade.cancels()).toEqual([]);
});
