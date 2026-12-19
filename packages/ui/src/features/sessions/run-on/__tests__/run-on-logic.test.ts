// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { checkoutDifferences, type CheckoutInfo } from '../checkout';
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

  it('forgets one binding only', () => {
    confirmWorkerBinding(key, 'w1');
    confirmWorkerBinding({ ...key, workerId: 'srv-2' }, 'w2');
    forgetWorkerBinding(key);
    expect(getWorkerBinding(key)).toBeUndefined();
    expect(getWorkerBinding({ ...key, workerId: 'srv-2' })).toBe('w2');
  });
});

describe('checkout differences', () => {
  const same: CheckoutInfo = { branch: 'main', ahead: 0, behind: 0, uncommitted: 0 };
  const names = { origin: 'This Mac', worker: 'build-01' };
  it.each<[string, CheckoutInfo | undefined, CheckoutInfo | undefined, string[]]>([
    ['nothing known differs', same, same, []],
    ['worker unreadable', same, undefined, ['Couldn’t read the checkout on build-01.']],
    ['origin unreadable', undefined, same, ['Couldn’t read the checkout on This Mac to compare.']],
    ['other branch', same, { ...same, branch: 'dev' }, ['This Mac is on main; build-01 is on dev.']],
    ['unpushed commits', { ...same, ahead: 1 }, same, ['This Mac has 1 commit not pushed.']],
    ['uncommitted files', { ...same, uncommitted: 3 }, same, ['3 uncommitted files stay on This Mac.']],
    ['worker behind', same, { ...same, behind: 2 }, ['build-01 is 2 commits behind its upstream.']],
  ])('%s', (_what, origin, worker, expected) => {
    expect(checkoutDifferences(origin, worker, names)).toEqual(expected);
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
  const read = { projectId: 'w1', checkout: { branch: 'main', ahead: 0, behind: 0, uncommitted: 0 } };

  it.each<[string, StateInputs, string, object?]>([
    ['no origin project', { ...base, handoff: { ...handoff(), origin: { worker: {} as never } } }, 'no-project'],
    ['projects not listed yet', { ...base, listed: false }, 'loading'],
    ['nothing bound offers only usable projects', base, 'choose', { projects: [w1], missing: false }],
    ['a bound project gone', { ...base, boundId: 'w2' }, 'choose', { missing: true }],
    ['bound, draft on another', { ...base, bound: w1, boundId: 'w1', target: 'w9' }, 'choose', { preselect: 'w9' }],
    ['bound, checkout not read', { ...base, bound: w1, boundId: 'w1', target: 'w1' }, 'checking'],
    [
      'differences to accept',
      { ...base, bound: w1, boundId: 'w1', target: 'w1', checkout: read, differences: ['x'] },
      'confirm-checkout',
    ],
    [
      'accepted',
      { ...base, handoff: handoff('w1'), bound: w1, boundId: 'w1', target: 'w1', checkout: read, differences: ['x'] },
      'ready',
    ],
  ])('%s', (_what, inputs, kind, more) => {
    expect(arrivalState(inputs)).toMatchObject({ kind, ...more });
  });
});
