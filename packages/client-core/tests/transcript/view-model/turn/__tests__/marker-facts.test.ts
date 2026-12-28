import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../../../../src/transcript/view-model/transcript-message';
import {
  markerFacts,
  removedSchedule,
  type MarkerContext,
} from '../../../../../src/transcript/view-model/turn/marker-facts';
import { call } from './fixtures';

const context = (overrides: Partial<MarkerContext> = {}): MarkerContext => ({ pending: new Set(), ...overrides });
const facts = (...[name, args, overrides, ctx]: [string, Record<string, unknown>, object?, Partial<MarkerContext>?]) =>
  markerFacts(call(name, args, overrides), context(ctx));
const json = (value: unknown) => ({ result: JSON.stringify(value) });

describe('what each pill says', () => {
  it('names a skill and opens on its SKILL.md', () => {
    const skill = { skillName: 'p:design', path: '/s/SKILL.md', content: 'a\nb\n' };
    expect(facts('Skill', { skill: 'design', args: 'x' }, {}, { skill })).toMatchObject({
      label: 'Used skill',
      target: '/design',

      body: { type: 'skill', path: '/s/SKILL.md', content: 'a\nb\n', args: 'x' },
    });
    expect(facts('Skill', { skill: 'design' }).body).toBeUndefined();
  });

  it('shows a plan as its markdown, and says how an approved one is carried out', () => {
    expect(facts('ExitPlanMode', { plan: '# Plan' })).toMatchObject({ icon: 'plan', label: 'Updated plan' });
    expect(facts('ExitPlanMode', { plan: '# Plan' }, { result: '' }).body).toEqual({
      type: 'markdown',
      text: '# Plan',
    });
    const approved = { result: 'User has approved your plan.\n\n## Approved Plan:\n# Do it' };
    expect(facts('ExitPlanMode', {}, approved, { mode: 'Auto-Edits' })).toMatchObject({
      icon: 'plan-approved',
      label: 'Plan approved',
      target: 'implementing with Auto-Edits',
      body: { type: 'markdown', text: '# Do it' },
    });
  });

  it.each([
    [45, 'in 45s'],
    [1200, 'in 20m'],
    [90, 'in 1m 30s'],
    [5400, 'in 1h 30m'],
    [7200, 'in 2h'],
  ])('schedules a wakeup of %i s %s', (delaySeconds, target) =>
    expect(facts('ScheduleWakeup', { delaySeconds })).toMatchObject({ label: 'Scheduled a wakeup', target }),
  );

  it('says at what time a wakeup comes once it is known when it was set', () => {
    const timing = { startedAt: new Date(2026, 10, 24, 17, 17).getTime() };
    expect(facts('ScheduleWakeup', { delaySeconds: 1200 }, { timing }).target).toMatch(/^for (5:37\sPM|17:37)$/);
  });

  it('reads a schedule from the result, else from the call', () => {
    expect(
      facts(
        'CronCreate',
        { cron: '0 9 * * *', prompt: 'Post' },
        json({ humanSchedule: 'daily at 9', recurring: true, durable: false }),
      ),
    ).toMatchObject({
      label: 'Scheduled',
      target: 'Post',
      receipt: 'daily at 9 · session-only',
      body: { text: 'Post' },
    });
    expect(facts('CronCreate', { cron: '0 9 * * *', recurring: false }, { result: 'ok' })).toMatchObject({
      target: '0 9 * * *',
      receipt: 'one-shot',
    });
  });

  it('lists jobs, and has nothing to open when there are none', () => {
    const listed = facts('CronList', {}, json([{ id: 'c1', cron: '0 9 * * *', recurring: true, prompt: 'Post' }]));
    expect(listed).toMatchObject({
      receipt: '1 job',
      body: { jobs: [{ id: 'c1', schedule: '0 9 * * *', cadence: 'recurring', prompt: 'Post' }] },
    });
    expect(facts('CronList', {}, json([]))).toMatchObject({ receipt: '0 jobs', body: undefined });
    expect(facts('CronList', {}, json({ jobs: [{ id: 'c1' }] }))).toMatchObject({ receipt: '1 job' });
  });

  it('keeps a list that came as prose, and counts nothing in it', () => {
    const result = 'c1: daily at 9 (recurring)\nc2: hourly';
    const listed = facts('CronList', {}, { result });
    expect(listed.body).toEqual({ type: 'note', text: result });
    expect(listed.receipt).toBeUndefined();
  });

  it('keeps a monitor running while its background task does', () => {
    const args = { command: 'pnpm dev' };
    expect(facts('Monitor', args, {}, { monitoring: true })).toMatchObject({ label: 'Monitoring', state: 'running' });
    expect(facts('Monitor', args)).toMatchObject({ label: 'Monitored', state: 'done', target: 'pnpm dev', mono: true });
    expect(facts('Monitor', { ...args, description: 'the build' })).toMatchObject({ target: 'the build', mono: true });
  });

  it('names a removed schedule by what it did, or says only that one was removed', () => {
    const set = (id: string, prompt: string) => call('CronCreate', { cron: '0 9 * * *', prompt }, json({ id }));
    const remove = call('CronDelete', { id: 'cron_91c2' });
    const loaded = [{ content: [set('cron_1', 'Water the plants'), set('cron_91c2', 'Post the review status')] }];
    const schedule = removedSchedule(remove, loaded as unknown as readonly TranscriptMessage[]);
    expect(facts('CronDelete', { id: 'cron_91c2' }, {}, { schedule })).toMatchObject({
      label: 'Removed schedule',
      target: 'Post the review status',
    });
    expect(removedSchedule(remove, [])).toBeUndefined();
    const unnamed = facts('CronDelete', { id: 'cron_91c2' });
    expect(unnamed).toMatchObject({ label: 'Removed a schedule' });
    expect(unnamed.target).toBeUndefined();
  });

  it('tells the three worktree operations apart', () => {
    expect(
      facts('EnterWorktree', {}, json({ worktreeBranch: 'feat/x', worktreePath: '/repo/worktrees/x' })),
    ).toMatchObject({
      icon: 'worktree-enter',
      label: 'Entered worktree',
      target: 'feat/x',
      hint: '/repo/worktrees/x',
    });
    expect(facts('ExitWorktree', { action: 'keep' })).toMatchObject({ icon: 'worktree-leave', receipt: 'kept' });
    expect(facts('ExitWorktree', { action: 'remove' })).toMatchObject({
      icon: 'worktree-remove',
      label: 'Removed worktree',
    });
  });

  it('keeps the path tooltip when the worktree path is also the target', () => {
    const path = '/repo/worktrees/x';
    expect(facts('EnterWorktree', {}, json({ worktreePath: path }))).toMatchObject({ target: path, hint: path });
  });

  it('shows a notification’s message and where it went', () => {
    expect(facts('PushNotification', { message: 'Done' }, { result: 'Sent to your phone' })).toMatchObject({
      label: 'Notified you:',
      target: 'Done',

      body: { type: 'note', text: 'Done', detail: 'Sent to your phone' },
    });
  });
});

describe('how a pill stands', () => {
  it('speaks in the present while the call runs', () => {
    const running = { result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } };
    expect(facts('EnterWorktree', { name: 'x' }, running)).toMatchObject({
      label: 'Entering worktree',
      state: 'running',
    });
  });

  it('opens a failed call on its error', () => {
    expect(facts('EnterWorktree', { name: 'x' }, { isError: true, result: 'no such branch' })).toMatchObject({
      state: 'failed',
      receipt: 'failed',
      label: 'Entering worktree',
      body: { type: 'answered', failed: true, text: 'no such branch', body: undefined },
    });
  });

  it('keeps a rejected plan, with what was said about it', () => {
    const plan = { type: 'markdown', text: '# Plan' };
    expect(facts('ExitPlanMode', { plan: '# Plan' }, { isError: true, result: 'Add tests first' })).toMatchObject({
      label: 'Updated plan',
      state: 'failed',
      body: { type: 'answered', failed: true, text: 'Add tests first', body: plan },
    });
    expect(facts('ExitPlanMode', { plan: '# Plan' }, { result: 'Keep planning' })).toMatchObject({
      state: 'done',
      body: { type: 'answered', failed: false, text: 'Keep planning', body: plan },
    });
  });

  it('claims neither work nor an end once nothing can finish its call', () => {
    const cut = { result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } };
    expect(facts('EnterWorktree', { name: 'x' }, cut, { live: false })).toMatchObject({
      state: 'done',
      label: 'Entering worktree',
      receipt: 'no result',
    });
    expect(facts('EnterWorktree', { name: 'x' }, cut, { live: false, cancelled: true })).toMatchObject({
      state: 'done',
      label: 'Entering worktree',
      receipt: 'stopped',
    });
  });
});
