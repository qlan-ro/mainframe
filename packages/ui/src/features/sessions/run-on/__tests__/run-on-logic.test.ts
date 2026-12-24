// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { compareCheckouts, type CheckoutComparison, type CheckoutInfo, type CheckoutSummaryStatus } from '../checkout';
import type { RunOnHandoff } from '../run-on-handoff';
import { arrivalState, type StateInputs } from '../use-run-on-arrival';
import { confirmWorkerBinding, forgetWorkerBinding, getWorkerBinding } from '../worker-bindings';

describe('worker bindings', () => {
  beforeEach(() => localStorage.clear());
  const key = { originWorkerId: 'local', originProjectId: 'p1', workerId: 'srv' };

  it.each([
    ['another worker', { ...key, workerId: 'srv-2' }],
    ['another origin project', { ...key, originProjectId: 'p2' }],
    ['another origin worker', { ...key, originWorkerId: 'srv-2' }],
  ])('never applies a confirmed binding to %s', (_what, other) => {
    confirmWorkerBinding(key, 'w1');
    expect(getWorkerBinding(key)).toBe('w1');
    expect(getWorkerBinding(other)).toBeUndefined();
  });

  it('can return from a project workspace to the confirmed origin until it is relinked', () => {
    const target = { ...key, workerId: 'workspace:a' };
    const back = { originWorkerId: target.workerId, originProjectId: 'remote', workerId: key.originWorkerId };
    confirmWorkerBinding(target, 'remote');
    expect(getWorkerBinding(back)).toBe('p1');
    confirmWorkerBinding(target, 'replacement');
    expect(getWorkerBinding(back)).toBeUndefined();
    expect(getWorkerBinding(target)).toBe('replacement');
  });

  it('forgets one binding only', () => {
    confirmWorkerBinding(key, 'w1');
    confirmWorkerBinding({ ...key, workerId: 'srv-2' }, 'w2');
    forgetWorkerBinding(key);
    expect(getWorkerBinding(key)).toBeUndefined();
    expect(getWorkerBinding({ ...key, workerId: 'srv-2' })).toBe('w2');
  });
});

describe('checkout comparison', () => {
  const COMMIT_A = '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const COMMIT_B = '2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const COMMIT_A_COLLIDE = '1111111bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const same: CheckoutInfo = { isGitRepo: true, branch: 'main', commit: COMMIT_A, ahead: 0, behind: 0, uncommitted: 0 };
  const names = { origin: 'This Mac', worker: 'build-01' };

  it.each<[string, CheckoutInfo | undefined, CheckoutInfo | undefined, CheckoutSummaryStatus, string[]]>([
    ['same branch and full commit with clean trees', same, same, 'match', []],
    [
      'same branch, different commit triggers review',
      same,
      { ...same, commit: COMMIT_B },
      'mismatch',
      ['This Mac is at 1111111; build-01 is at 2222222.'],
    ],
    [
      'full hash equality catches 7-char prefix collision',
      same,
      { ...same, commit: COMMIT_A_COLLIDE },
      'mismatch',
      ['This Mac is at 1111111aaaa; build-01 is at 1111111bbbb.'],
    ],
    [
      'same commit with uncommitted files on origin does not assume same files',
      { ...same, uncommitted: 2 },
      same,
      'uncommitted',
      ['2 uncommitted files stay on this Mac.'],
    ],
    [
      'same commit with uncommitted files on worker does not assume same files',
      same,
      { ...same, uncommitted: 1 },
      'uncommitted',
      ['build-01 has 1 uncommitted file.'],
    ],
    [
      'different branch on same commit',
      same,
      { ...same, branch: 'dev' },
      'mismatch',
      ['This Mac is on main; build-01 is on dev.'],
    ],
    [
      'detached HEAD vs named branch',
      { ...same, branch: null },
      same,
      'mismatch',
      ['This Mac is on detached HEAD; build-01 is on main.'],
    ],
    ['both detached HEAD on same commit', { ...same, branch: null }, { ...same, branch: null }, 'match', []],
    ['unpushed commits', { ...same, ahead: 1 }, same, 'mismatch', ['This Mac has 1 commit not pushed.']],
    ['worker behind', same, { ...same, behind: 2 }, 'mismatch', ['build-01 is 2 commits behind its upstream.']],
    ['worker unreadable', same, undefined, 'unavailable', ['Couldn’t read the checkout on build-01.']],
    ['origin unreadable', undefined, same, 'unavailable', ['Couldn’t read the checkout on this Mac to compare.']],
    [
      'worker is not a git repo',
      same,
      { ...same, isGitRepo: false, branch: null, commit: null },
      'unavailable',
      ['build-01 is not a Git repository, so revisions can’t be compared.'],
    ],
    [
      'files that stay behind, whatever the worker has',
      { ...same, uncommitted: 1 },
      { ...same, isGitRepo: false, branch: null, commit: null },
      'uncommitted',
      ['build-01 is not a Git repository, so revisions can’t be compared.', '1 uncommitted file stays on this Mac.'],
    ],
    [
      'unborn repo has no commits yet',
      { ...same, commit: null },
      same,
      'unavailable',
      ['This Mac has no commits yet.'],
    ],
  ])('%s', (_what, origin, worker, status, messages) => {
    const result = compareCheckouts(origin, worker, names);
    expect(result.status).toBe(status);
    expect(result.differences.map((d) => d.message)).toEqual(messages);
  });
});

describe('arrival state', () => {
  const w1 = { id: 'w1', name: 'website', path: '/srv/web' } as Project;
  const gone = { id: 'w2', name: 'old', path: '/srv/old', available: false } as Project;
  const handoff = (acceptedProjectId?: string): RunOnHandoff => ({
    workerId: 'srv',
    origin: { worker: { id: 'local' } as never, project: { id: 'p1', name: 'Website', path: '/src/web' } },
    acceptedProjectId,
  });
  const base: StateInputs = { handoff: handoff(), listed: true, projects: [w1, gone] };
  const read = {
    projectId: 'w1',
    checkout: {
      isGitRepo: true,
      branch: 'main',
      commit: '1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      ahead: 0,
      behind: 0,
      uncommitted: 0,
    },
  };
  const diff: CheckoutComparison = {
    status: 'mismatch',
    originCommit: '1111111',
    workerCommit: '2222222',
    differences: [{ kind: 'mismatch', message: 'x' }],
  };

  it.each<[string, StateInputs, string, object?]>([
    ['no origin project', { ...base, handoff: { ...handoff(), origin: { worker: {} as never } } }, 'no-project'],
    ['projects not listed yet', { ...base, listed: false }, 'loading'],
    ['nothing bound offers only usable projects', base, 'choose', { projects: [w1], missing: false }],
    ['a bound project gone', { ...base, boundId: 'w2' }, 'choose', { missing: true }],
    ['bound, draft on another', { ...base, bound: w1, boundId: 'w1', target: 'w9' }, 'choose', { preselect: 'w9' }],
    ['bound, checkout not read', { ...base, bound: w1, boundId: 'w1', target: 'w1' }, 'checking'],
    [
      'differences to accept',
      { ...base, bound: w1, boundId: 'w1', target: 'w1', checkout: read, comparison: diff },
      'confirm-checkout',
    ],
    [
      'accepted',
      { ...base, handoff: handoff('w1'), bound: w1, boundId: 'w1', target: 'w1', checkout: read, comparison: diff },
      'ready',
    ],
  ])('%s', (_what, inputs, kind, more) => {
    expect(arrivalState(inputs)).toMatchObject({ kind, ...more });
  });
});
