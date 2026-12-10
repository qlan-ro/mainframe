/** Side-band daemon events, mapped to the state events of one chat. */
import { expect, it, vi } from 'vitest';
import type {
  BackgroundTask,
  Chat,
  ClaudeWorkflowRun,
  DaemonEvent,
  WorktreeSwitchOffer,
} from '@qlan-ro/mainframe-types';
import { routeDaemonEvent } from '../../src/controller/chat-event-router';
import type { ChatStateEvent } from '../../src/controller/chat-thread-state';
import { handleDaemonEvent } from '../../src/controller/handle-daemon-event';

const CHAT = 'chat-abc';
const OTHER = 'chat-other';
const NOOP = { kind: 'noop' };

const task = (overrides: Partial<BackgroundTask> = {}): BackgroundTask => ({
  id: 'a-1',
  kind: 'agent',
  toolName: 'Bash',
  toolUseId: 'tu-1',
  command: 'pnpm dev',
  description: 'reviewer subagent',
  outputPath: '/p/a-1',
  startedAt: 4200,
  endedAt: null,
  status: 'running',
  lastOutputLine: null,
  summary: null,
  usage: null,
  ...overrides,
});
const ACTIVITY = { id: 'a-1', kind: 'agent', description: 'reviewer subagent', startedAt: 4200 };
const ENDED = { type: 'background.ended', taskId: 'a-1' };
const RUN = { taskId: 'task-1', status: 'completed', totalTokens: 900 } as ClaudeWorkflowRun;
const OFFER: WorktreeSwitchOffer = { chatId: CHAT, worktreePath: '/wt/alpha', branchName: 'alpha', detectedAt: 1_000 };
const REMOVED = { type: 'worktree.offer.removed', worktreePath: '/wt/alpha' };

it.each<[string, DaemonEvent['type'], object, object]>([
  ['a started task', 'background_task.started', { task: task() }, { type: 'background.upsert', task: ACTIVITY }],
  [
    'a bash task without a description',
    'background_task.started',
    { task: task({ kind: 'bash', description: '' }) },
    { type: 'background.upsert', task: { ...ACTIVITY, kind: 'bash', description: 'pnpm dev' } },
  ],
  [
    'an adopt replay of a finished task',
    'background_task.started',
    { task: task({ status: 'failed', endedAt: 5000 }) },
    ENDED,
  ],
  [
    'a task that learned its workflow',
    'background_task.updated',
    { task: task({ kind: 'workflow', workflowName: 'deploy', runId: 'run_1' }) },
    { type: 'background.upsert', task: { ...ACTIVITY, kind: 'workflow', workflowName: 'deploy', runId: 'run_1' } },
  ],
  ['a completed task', 'background_task.updated', { task: task({ status: 'completed', endedAt: 5000 }) }, ENDED],
  ['an ended task', 'background_task.ended', { task: task({ status: 'stopped', endedAt: 5000 }) }, ENDED],
  ['a workflow run', 'claude_workflow.run.updated', { run: RUN }, { type: 'workflow.run.updated', run: RUN }],
  ['an offer', 'worktree.offer.raised', { offer: OFFER }, { type: 'worktree.offer.added', offer: OFFER }],
  ['a dismissed offer', 'worktree.offer.resolved', { worktreePath: '/wt/alpha', outcome: 'dismissed' }, REMOVED],
  ['an accepted offer', 'worktree.offer.resolved', { worktreePath: '/wt/alpha', outcome: 'accepted' }, REMOVED],
  ['offers', 'worktree.offer.snapshot', { offers: [OFFER] }, { type: 'worktree.offer.snapshot', offers: [OFFER] }],
  ['no offers', 'worktree.offer.snapshot', { offers: [] }, { type: 'worktree.offer.snapshot', offers: [] }],
  ['an error', 'error', { error: 'boom' }, { type: 'run.failed', error: 'boom' }],
])('%s reaches only the chat it names', (_name, type, payload, event) => {
  const daemonEvent = (chatId: string) => ({ type, chatId, ...payload }) as DaemonEvent;
  expect(handleDaemonEvent(daemonEvent(CHAT), CHAT, false)).toEqual({ kind: 'event', event });
  expect(handleDaemonEvent(daemonEvent(OTHER), CHAT, false)).toEqual(NOOP);
});

it('an error naming no chat fails the current run', () => {
  const event = { type: 'run.failed', error: 'boom' };
  expect(handleDaemonEvent({ type: 'error', error: 'boom' }, CHAT, false)).toEqual({ kind: 'event', event });
});

it.each([
  [false, { type: 'run.stopped' }],
  [true, { type: 'run.started', replayed: true }],
])('chat.updated isRunning %s drives the run only while the facade is detached', (isRunning, event) => {
  const updated = { type: 'chat.updated', chat: { id: CHAT, isRunning } } as DaemonEvent;
  expect(handleDaemonEvent(updated, CHAT, false)).toEqual({ kind: 'event', event });
  expect(handleDaemonEvent(updated, CHAT, true)).toEqual(NOOP);
});

it('chat.updated resyncs the config and the background tasks of its own chat, clearing absent ones', () => {
  const route = (chat: Partial<Chat>) => {
    const dispatched: ChatStateEvent[] = [];
    const host = {
      getChatId: () => CHAT,
      dispatch: (event: ChatStateEvent) => dispatched.push(event),
      isFacadeAttached: () => false,
    };
    const effects = { reportError: vi.fn(), requestWorkspaceTrust: vi.fn() };
    routeDaemonEvent({ type: 'chat.updated', chat: chat as Chat }, host, effects);
    return dispatched;
  };
  const tasks = [{ id: 'a-1', kind: 'agent' as const, description: 'reviewer', startedAt: 9000 }];
  const busy = { id: CHAT, backgroundActivity: { total: 1, byKind: { agent: 1 }, tasks } };
  expect(route(busy)).toEqual([
    { type: 'chat.config.updated', chat: busy },
    { type: 'background.snapshot', tasks },
  ]);
  expect(route({ id: CHAT })).toContainEqual({ type: 'background.snapshot', tasks: [] });
  expect(route({ ...busy, id: OTHER })).toEqual([]);
});
