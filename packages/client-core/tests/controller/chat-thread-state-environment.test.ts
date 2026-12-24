/** What the side-band socket says of a chat: its config, context usage, background work and worktree offers. */
import { describe, expect, it } from 'vitest';
import type { BackgroundActivityTask, Chat, ClaudeWorkflowRun, WorktreeSwitchOffer } from '@qlan-ro/mainframe-types';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
  type ChatThreadState,
} from '../../src/controller/chat-thread-state';

const empty = createChatThreadState('c1');
const reduce = (events: ChatStateEvent[], from: ChatThreadState = empty) => events.reduce(reduceChatThreadState, from);
const config = (chat: Chat) => ({ type: 'chat.config.updated', chat }) as const;
const chat = { id: 'c1', adapterId: 'claude', permissionMode: 'default' } as Chat;

describe('chat config', () => {
  const VIEW_FIELDS: Partial<Chat> = {
    adapterId: 'codex',
    claudeSessionId: 'sess-1',
    displayStatus: 'working',
    isRunning: true,
    status: 'archived',
    model: 'opus',
    permissionMode: 'auto',
    effectivePermissionMode: 'acceptEdits',
    planMode: true,
    worktreePath: '/wt/feature-x',
    branchName: 'feature-x',
    directoryMissing: true,
    missingDirectoryPath: '/gone/proj',
    transcriptMissing: true,
    noProject: true,
    contextLostAt: '2026-09-24T00:00:00.000Z',
    sideChatId: 'side-1',
    delegation: { taskId: 'task-1', role: 'review', status: 'completed' },
  };
  it.each(Object.entries(VIEW_FIELDS))('adopts a chat that differs only in %s, then back', (field, value) => {
    const changed = { ...chat, [field]: value };
    const restored = { ...chat };
    const after = reduce([config(chat), config(changed)]);
    expect(after.chatConfig).toBe(changed);
    expect(reduce([config(restored)], after).chatConfig).toBe(restored);
  });

  it('ignores a chat that only cost more', () => {
    const adopted = reduce([config(chat)]);
    expect(reduce([config({ ...chat, totalCost: 42 })], adopted)).toBe(adopted);
  });
});

describe('context usage', () => {
  const live = (percentage: number, totalTokens: number) =>
    ({ type: 'context.usage', percentage, totalTokens, maxTokens: 967_000 }) as const;
  const persisted = { ...chat, lastContextTotalTokens: 151_000, lastContextMaxTokens: 967_000 };

  it('takes each live report, and returns the same state for a repeated one', () => {
    const first = reduce([live(5, 50_000)]);
    expect(first.contextUsage).toEqual({ percentage: 5, totalTokens: 50_000, maxTokens: 967_000 });
    expect(reduce([live(5, 50_000)], first)).toBe(first);
    expect(reduce([live(6, 60_000)], first).contextUsage).toEqual({
      percentage: 6,
      totalTokens: 60_000,
      maxTokens: 967_000,
    });
  });

  it.each([
    ['nothing in memory', empty],
    ['a stale report', reduce([live(5, 50_000)])],
  ])('adopts the persisted totals over %s', (_name, before) => {
    const after = reduce([config(persisted)], before);
    expect(after.contextUsage).toEqual({
      percentage: (151_000 / 967_000) * 100,
      totalTokens: 151_000,
      maxTokens: 967_000,
    });
    expect(reduce([config({ ...persisted })], after)).toBe(after);
  });

  it('keeps what it has when the persisted totals match it or are absent', () => {
    const before = reduce([live(15.6, 151_000)]);
    expect(reduce([config(persisted)], before).contextUsage).toBe(before.contextUsage);
    expect(reduce([config(chat)], before).contextUsage).toBe(before.contextUsage);
    expect(reduce([config(chat)]).contextUsage).toBeNull();
  });

  it.each([
    ['the chat moves to a provider that has not reported yet', { ...chat, adapterId: 'codex' } as Chat],
    ['the context of the same provider is cleared', chat],
  ])('drops the old totals when %s', (_name, next) => {
    const cleared = reduce([config(persisted), live(16, 155_000), config(next)]);
    expect(cleared.contextUsage).toBeNull();
    expect(reduce([config({ ...next })], cleared)).toBe(cleared);
    expect(reduce([live(5, 50_000)], cleared).contextUsage?.percentage).toBe(5);
  });
});

describe('background tasks', () => {
  const task = (id: string, overrides: Partial<BackgroundActivityTask> = {}): BackgroundActivityTask => ({
    id,
    kind: 'agent',
    description: `desc-${id}`,
    startedAt: 1000,
    ...overrides,
  });
  const upsert = (added: BackgroundActivityTask) => ({ type: 'background.upsert', task: added }) as const;
  const snapshot = (...tasks: BackgroundActivityTask[]) => ({ type: 'background.snapshot', tasks }) as const;

  it('upserts and ends a task by id', () => {
    const renamed = task('a', { description: 'renamed' });
    const both = reduce([upsert(task('a')), upsert(task('b', { kind: 'bash' })), upsert(renamed)]);
    expect(both.backgroundTasks).toEqual({ a: renamed, b: task('b', { kind: 'bash' }) });
    expect(reduce([{ type: 'background.ended', taskId: 'b' }], both).backgroundTasks).toEqual({ a: renamed });
    expect(reduce([{ type: 'background.ended', taskId: 'ghost' }])).toBe(empty);
  });

  it('a snapshot replaces the set, and one that changes nothing keeps the state', () => {
    const before = reduce([upsert(task('stale')), snapshot(task('a'), task('w', { kind: 'workflow' }))]);
    expect(before.backgroundTasks).toEqual({ a: task('a'), w: task('w', { kind: 'workflow' }) });
    expect(reduce([snapshot(task('a'), task('w', { kind: 'workflow' }))], before)).toBe(before);
    const changes = [{ recovered: true as const }, { workflowName: 'deploy' }, { runId: 'run_1' }, { id: 'other' }];
    for (const changed of changes.map((change) => task('w', { kind: 'workflow', ...change }))) {
      const after = reduce([snapshot(task('a'), changed)], before);
      expect(after.backgroundTasks).toEqual({ a: task('a'), [changed.id]: changed });
    }
    expect(reduce([snapshot()], before).backgroundTasks).toEqual({});
  });
});

it('a workflow run replaces the one of its task whole, and seeding replaces them all', () => {
  const run = (taskId: string, overrides: Partial<ClaudeWorkflowRun> = {}): ClaudeWorkflowRun => ({
    taskId,
    status: 'running',
    source: 'snapshot',
    totalTokens: 0,
    durationMs: 0,
    phases: [],
    agents: [],
    ...overrides,
  });
  const updated = (next: ClaudeWorkflowRun) => ({ type: 'workflow.run.updated', run: next }) as const;
  const done = run('two', { status: 'completed' });
  const planned = run('one', { phases: [{ index: 0, title: 'Plan' }] });
  const both = reduce([updated(planned), updated(done), updated(run('one', { totalTokens: 500 }))]);
  expect(both.workflowRuns).toEqual({ one: run('one', { totalTokens: 500 }), two: done });
  const seeded = (...runs: ClaudeWorkflowRun[]) => reduce([{ type: 'workflow.runs.seeded', runs }], both).workflowRuns;
  expect(seeded(run('three'), done)).toEqual({ three: run('three'), two: done });
  expect(seeded(run('three'))).toEqual({ three: run('three') });
  expect(seeded()).toEqual({});
});

describe('worktree offers', () => {
  const offer = (name: string, overrides: Partial<WorktreeSwitchOffer> = {}): WorktreeSwitchOffer => ({
    chatId: 'c1',
    worktreePath: `/wt/${name}`,
    branchName: name,
    detectedAt: 1_000,
    ...overrides,
  });
  const added = (next: WorktreeSwitchOffer) => ({ type: 'worktree.offer.added', offer: next }) as const;
  const snapshot = (...offers: WorktreeSwitchOffer[]) => ({ type: 'worktree.offer.snapshot', offers }) as const;
  const [alpha, beta] = [offer('alpha'), offer('beta', { branchName: null })];

  it('are added and removed by path', () => {
    const redetected = offer('alpha', { branchName: 'alpha-v2', detectedAt: 3_000 });
    const both = reduce([added(alpha), added(beta), added(redetected)]);
    expect(both.worktreeOffers).toEqual({ '/wt/alpha': redetected, '/wt/beta': beta });
    const removed = { type: 'worktree.offer.removed', worktreePath: '/wt/alpha' } as const;
    expect(reduce([removed], both).worktreeOffers).toEqual({ '/wt/beta': beta });
    expect(reduce([removed])).toBe(empty);
  });

  it('are replaced by a snapshot, and one that changes nothing keeps the state', () => {
    const before = reduce([added(offer('stale')), snapshot(alpha, beta)]);
    expect(before.worktreeOffers).toEqual({ '/wt/alpha': alpha, '/wt/beta': beta });
    expect(reduce([snapshot({ ...alpha }, { ...beta })], before)).toBe(before);
    for (const changed of [offer('gamma'), { ...beta, branchName: 'beta' }, { ...beta, detectedAt: 2_000 }]) {
      const after = reduce([snapshot(alpha, changed)], before);
      expect(after.worktreeOffers).toEqual({ '/wt/alpha': alpha, [changed.worktreePath]: changed });
    }
    expect(reduce([snapshot()], before).worktreeOffers).toEqual({});
  });

  it('an accepted switch settles once the chat names the target, changed or not, and can be dropped', () => {
    const on = (worktreePath: string) => ({ ...chat, worktreePath });
    const target = on('/wt/alpha');
    const started = { type: 'worktree.switch.started', worktreePath: '/wt/alpha' } as const;
    const restarting = { worktreePath: '/wt/alpha', phase: 'restarting' };
    const begun = reduce([config(on('/repo')), started]);
    expect(begun.switching).toEqual(restarting);
    expect(reduce([config(on('/wt/gamma'))], begun).switching).toEqual(restarting);

    const settled = { worktreePath: '/wt/alpha', phase: 'settled' };
    expect(reduce([config(target)], begun)).toMatchObject({ switching: settled, chatConfig: target });
    expect(reduce([config(target), started, config({ ...target })]).switching).toEqual(settled);

    expect(reduce([{ type: 'worktree.switch.failed' }], begun).switching).toBeNull();
    expect(reduce([{ type: 'worktree.switch.cleared' }], begun).switching).toBeNull();
  });
});
