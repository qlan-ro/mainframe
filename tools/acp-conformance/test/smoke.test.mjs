import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { join } from 'node:path';
import { HARNESS_ROOT, readJson } from '../lib/pin.mjs';
import { ProtocolSchema } from '../lib/protocol.mjs';
import { runScenarios, SCENARIOS } from '../smoke/runner.mjs';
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

  test('every baseline scenario passes', async () => {
    const report = await drive(mock.target);
    assert.deepEqual(failures(report), []);
    assert.equal(report.summary.pass, SCENARIOS.length);
  });

  test('every scenario also passes with optional enhancements negotiated', async () => {
    const report = await drive(mock.target, { profile: 'enhanced', enhancements });
    assert.deepEqual(failures(report), []);
  });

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
];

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
      const mock = await startMockTarget({ defects: [defect] });
      try {
        const report = await drive(mock.target, { only: [scenario] });
        const [result] = report.results;
        assert.equal(result.status, 'fail', `${scenario} should fail with defect ${defect}`);
        assert.match(result.message, new RegExp(rule.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
        const expected = await drive(mock.target, { only: [scenario], knownFailures: { [scenario]: defect } });
        assert.equal(expected.results[0].status, 'xfail');
        assert.equal(expected.ok, true);
      } finally {
        await mock.stop();
      }
    });
  }
});
