/** How background tasks, schedules and delegated chats become Activity entries. */
import { expect, it } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import type { BackgroundTask, TaskStatus } from '@qlan-ro/mainframe-types';
import { delegatedTasksOf } from '@/features/sessions/view-model/agent-provenance';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { anchorEntries } from '../activity-anchor';
import { delegatedEntries, scheduledEntries, taskEntries } from '../activity-model';
import { transcriptTools } from '../activity-tools';

const call = (toolCallId: string, toolName: string, args: object, result?: string, minute = 0) =>
  ({
    id: `message-${toolCallId}`,
    role: 'assistant',
    createdAt: new Date(60_000 * minute),
    content: [{ type: 'tool-call', toolCallId, toolName, args, result }],
  }) as unknown as ThreadMessage;
/** A running task that the call of the same id started. */
const task = (id: string, overrides: Partial<BackgroundTask> = {}) =>
  ({
    id,
    toolUseId: id,
    kind: 'agent',
    toolName: 'Bash',
    description: id,
    status: 'running',
    ...overrides,
  }) as BackgroundTask;
const child = (id: string, status: TaskStatus, live: { isRunning?: boolean; hasPending?: boolean } = {}) =>
  ({
    id,
    title: `Review ${id}`,
    custom: { updatedAt: 2000, parentChatId: 'parent', delegation: { taskId: id, status }, ...live },
  }) as unknown as SessionItem;

it('names a task by its kind and by the call that started it, and drops a foreground command that ended', () => {
  const monitor = { kind: 'other', toolName: 'Monitor', command: 'Watch events' } as const;
  const ended = { kind: 'bash', status: 'completed', endedAt: 180_000 } as const;
  const tasks = [
    task('claude'),
    task('codex'),
    task('codex-named'),
    task('live', { kind: 'bash', command: 'pnpm build' }),
    task('foreground', ended),
    task('background', ended),
    task('socket', monitor),
    task('incidents', monitor),
    task('unknown', { kind: 'other' }),
  ];
  const tools = transcriptTools([
    call('claude', 'Task', { subagent_type: 'explorer', prompt: 'Inspect both paths' }),
    call('codex', 'CollabAgent', {}),
    call('codex-named', 'CollabAgent', { agentName: 'Maxwell' }),
    call('live', 'Bash', {}),
    call('foreground', 'Bash', {}),
    call('background', 'Bash', { run_in_background: true }),
    call('socket', 'Monitor', { url: 'wss://events.example' }),
    call('incidents', 'Monitor', { serverName: 'alerts', toolName: 'watch_incidents' }),
  ]);
  expect(taskEntries(tasks, tools)).toMatchObject([
    {
      id: 'task:claude',
      kind: 'subagent',
      title: 'claude',
      detail: 'explorer',
      prompt: 'Inspect both paths',
      source: { messageId: 'message-claude', toolCallId: 'claude' },
    },
    { title: 'codex', detail: 'Codex agent' },
    { title: 'codex-named', detail: 'Maxwell' },
    { kind: 'command', title: 'live', command: 'pnpm build', state: 'running' },
    { kind: 'command', title: 'background', state: 'completed', endedAt: 180_000 },
    { kind: 'monitor', title: 'socket', command: 'wss://events.example' },
    { kind: 'monitor', title: 'incidents', command: 'alerts / watch_incidents' },
    { kind: 'background', title: 'unknown', state: 'running' },
  ]);
});

it('keeps a schedule waiting until it is deleted, after its due time too', () => {
  const cron = { cron: '*/30 * * * *', prompt: 'Re-run e2e', recurring: true };
  const created = JSON.stringify({ id: 'cron-1', humanSchedule: 'Every 30 min', nextRunAt: 120_000 });
  const tools = transcriptTools([
    call('create', 'CronCreate', cron, created, 1),
    call('wakeup', 'ScheduleWakeup', { prompt: 'Check CI', delaySeconds: 240 }, '{}', 1),
  ]);
  expect(scheduledEntries(tools)).toMatchObject([
    { id: 'schedule:cron-1', title: 'Re-run e2e', state: 'scheduled', nextAt: 120_000 },
    { id: 'schedule:wakeup', title: 'Check CI', state: 'scheduled', nextAt: 300_000 },
  ]);
  const deleted = transcriptTools([call('delete', 'CronDelete', { id: 'cron-1' }, '{}', 3)]);
  expect(scheduledEntries([...tools, ...deleted])[0]).toMatchObject({ state: 'removed', endedAt: 180_000 });
});

it('keeps the outcome of a delegated task beside what its chat does now, and links the call that created it', () => {
  const items = [
    child('live', 'running'),
    child('waiting', 'running', { isRunning: true, hasPending: true }),
    child('failed', 'failed'),
    child('interrupted', 'interrupted'),
    child('resumed', 'interrupted', { isRunning: true }),
    child('resumed-waiting', 'interrupted', { hasPending: true }),
  ];
  const result = JSON.stringify({ taskId: 'live', childChatId: 'live' });
  const tools = transcriptTools([call('c', 'mcp__mainframe__delegate_task', { task: 'Check tests' }, result)]);
  const resumed = 'Sub-agent · resumed, earlier interrupted';
  const source = { messageId: 'message-c', toolCallId: 'c' };
  expect(delegatedEntries(delegatedTasksOf(items, 'parent'), tools)).toMatchObject([
    { title: 'Review live', state: 'running', detail: 'Sub-agent', endedAt: undefined, prompt: 'Check tests', source },
    { title: 'Review waiting', state: 'needs-you', source: undefined },
    { title: 'Review failed', state: 'failed', endedAt: 2000 },
    { title: 'Review interrupted', state: 'stopped', detail: 'Sub-agent', endedAt: 2000 },
    { title: 'Review resumed', state: 'running', detail: resumed, endedAt: undefined },
    { title: 'Review resumed-waiting', state: 'needs-you', detail: resumed },
  ]);
  expect(delegatedTasksOf(items, 'live')).toEqual([]);
});

it('places a task that names no call at the message before it, as long as that is loaded', () => {
  const messages = [call('read', 'Read', {}, undefined, 2), call('later', 'Read', {}, undefined, 6)];
  const entries = [
    ...taskEntries(
      [
        task('after-read', { toolUseId: '', startedAt: 240_000 }),
        task('before-all', { toolUseId: '', startedAt: 60_000 }),
        task('call-gone', { startedAt: 60_000 }),
      ],
      transcriptTools(messages),
    ),
    // A delegated task whose call is not loaded.
    ...delegatedEntries(delegatedTasksOf([child('child', 'running')], 'parent'), []),
  ];
  const sources = (hasMore: boolean) => anchorEntries(entries, messages, hasMore).map(({ source }) => source);
  const read = { messageId: 'message-read', approximate: true };
  const gone = { messageId: undefined, toolCallId: 'call-gone' };
  expect(sources(true)).toEqual([read, undefined, gone, undefined]);
  expect(sources(false)).toEqual([read, read, gone, undefined]);
});
