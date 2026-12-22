import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { join } from 'node:path';
import { HARNESS_ROOT, readJson } from '../lib/pin.mjs';
import { ProtocolSchema } from '../lib/protocol.mjs';
import { GROUPS, runScenarios, SCENARIOS } from '../smoke/runner.mjs';
import { openSocket } from '../smoke/transport.mjs';
import { startMockTarget } from './support/fixture-env.mjs';

process.env.ACP_CONFORMANCE_DISPOSABLE = '1';
const protocol = ProtocolSchema.pinned();
const enhancements = readJson(join(HARNESS_ROOT, 'fixtures', 'enhancements.example.json'));

async function drive(target, options = {}) {
  return runScenarios({ target, protocol, connect: openSocket, timeoutMs: 5000, profile: 'baseline', ...options });
}

const failures = (report) => report.results.filter((r) => r.status !== 'pass').map((r) => `${r.id}: ${r.message}`);

describe('against a conformant mock agent', () => {
  let mock;
  before(async () => {
    mock = await startMockTarget();
  });
  after(() => mock.stop());

  for (const [profile, options] of [
    ['baseline', {}],
    ['enhanced', { profile: 'enhanced', enhancements }],
  ]) {
    test(`every scenario of every fixture group passes in the ${profile} profile`, async () => {
      let passed = 0;
      for (const group of GROUPS) {
        const target = await startMockTarget({ group });
        try {
          const report = await drive(target.target, { group, ...options });
          assert.deepEqual(failures(report), [], `fixture group ${group}`);
          passed += report.summary.pass;
        } finally {
          await target.stop();
        }
      }
      assert.equal(passed, SCENARIOS.length);
    });
  }

  test('a listed known failure that passes is reported as xpass and fails the run', async () => {
    const report = await drive(mock.target, {
      only: ['init.handshake'],
      knownFailures: { 'init.handshake': 'listed' },
    });
    assert.equal(report.results[0].status, 'xpass');
    assert.equal(report.ok, false);
  });
});

const DEFECT_CASES = [
  {
    defect: 'prompt-without-message-id',
    scenario: 'prompt.insert-idle',
    rule: 'missing required property "messageId"',
  },
  { defect: 'reply-before-replay', scenario: 'resume.replay-from-start', rule: 'replay_complete precedes' },
  { defect: 'no-session-new', scenario: 'session.new', rule: 'session/new in a registered project root succeeds' },
  { defect: 'unnegotiated-heartbeat', scenario: 'init.handshake', rule: 'only after negotiating' },
  { defect: 'pre-init-wrong-code', scenario: 'init.pre-init-rejected', rule: '-32600' },
  { defect: 'idle-without-cancelled', scenario: 'prompt.cancel', rule: 'stopReason cancelled' },
  { defect: 'any-cwd', scenario: 'session.unregistered-cwd', rule: 'no registered project is refused with -32602' },
  { defect: 'gate-kept-elsewhere', scenario: 'permission.offered-option', rule: 'withdrawn on the others' },
  {
    defect: 'cancel-keeps-gates',
    scenario: 'permission.peer-cancel',
    rule: 'session/cancel withdraws each pending permission request',
  },
  { defect: 'late-answer-resumes', scenario: 'permission.peer-cancel', rule: 'does not resume the cancelled work' },
  { defect: 'form-to-plain-client', scenario: 'elicitation.form', rule: 'never sends elicitation/create' },
  {
    defect: 'plan-settles-on-presentation',
    scenario: 'plan.proposal-gate',
    rule: 'does not resume work while its gate is open',
  },
  { defect: 'plan-kept', scenario: 'plan.proposal-gate', rule: 'withdrawn with plan_removed' },
  { defect: 'child-before-announce', scenario: 'subagent.announce', rule: 'Nothing names a child' },
  { defect: 'child-replay-without-marker', scenario: 'subagent.replay', rule: 'exactly one replay_complete' },
  { defect: 'child-accepts-requests', scenario: 'subagent.restricted', rule: 'refused with -32602' },
];
const groupOf = (id) => SCENARIOS.find((s) => s.id === id).group;

const BLOCKED_ROW = { reason: 'fixture', blockedBy: 'session/new' };
const KIND_CASES = [
  { name: 'unlisted, it is blocked and fails the run', defect: 'no-session-new', listed: undefined, status: 'blocked' },
  {
    name: 'listed as blocked, it is an expected failure',
    defect: 'no-session-new',
    listed: BLOCKED_ROW,
    status: 'xfail',
  },
  {
    name: 'listed as independent, the change of kind fails',
    defect: 'no-session-new',
    listed: 'fixture',
    status: 'fail',
    message: /listed as an independent failure, observed blocked by session\/new/,
  },
  {
    name: 'listed as blocked but failing on its own, the change of kind fails',
    defect: 'prompt-without-message-id',
    listed: BLOCKED_ROW,
    status: 'fail',
    message: /listed as blocked by session\/new, observed an independent failure/,
  },
];

describe('a scenario whose prerequisite method is missing', () => {
  for (const { name, defect, listed, status, message } of KIND_CASES) {
    test(name, async () => {
      const mock = await startMockTarget({ defects: [defect] });
      try {
        const only = ['prompt.insert-idle'];
        const report = await drive(mock.target, { only, knownFailures: listed && { [only[0]]: listed } });
        const [result] = report.results;
        assert.equal(result.status, status, result.message);
        assert.equal(report.ok, status === 'xfail');
        if (message) assert.match(result.message, message);
      } finally {
        await mock.stop();
      }
    });
  }
});

describe('against a mock agent that breaks one rule', () => {
  for (const { defect, scenario, rule } of DEFECT_CASES) {
    test(`${defect} fails ${scenario}`, async () => {
      const group = groupOf(scenario);
      const mock = await startMockTarget({ defects: [defect], group });
      try {
        const report = await drive(mock.target, { only: [scenario], group });
        const [result] = report.results;
        assert.equal(result.status, 'fail', `${scenario} should fail with defect ${defect}`);
        assert.match(result.message, new RegExp(rule.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
        const expected = await drive(mock.target, { only: [scenario], group, knownFailures: { [scenario]: defect } });
        assert.equal(expected.results[0].status, 'xfail');
        assert.equal(expected.ok, true);
      } finally {
        await mock.stop();
      }
    });
  }
});
