import { ScenarioContext } from './context.mjs';
import { check, expectNoViolations } from './expect.mjs';
import { GROUPS } from './recordings.mjs';
import discovery from './scenarios/discovery.mjs';
import elicitation from './scenarios/elicitation.mjs';
import handshake from './scenarios/handshake.mjs';
import lifecycle from './scenarios/lifecycle.mjs';
import pairing from './scenarios/pairing.mjs';
import permissions from './scenarios/permissions.mjs';
import plans from './scenarios/plans.mjs';
import prompts from './scenarios/prompts.mjs';
import resume from './scenarios/resume.mjs';
import sessions from './scenarios/sessions.mjs';
import subagents from './scenarios/subagents.mjs';

export { GROUPS };
const inGroup = (group, scenarios) => scenarios.map((scenario) => ({ group, ...scenario }));
/** Each scenario runs against a target prepared for its fixture group; a scenario may name its own. */
export const SCENARIOS = [
  ...inGroup('standard', [...pairing, ...handshake, ...sessions, ...prompts, ...resume, ...lifecycle, ...discovery]),
  ...inGroup('permission', permissions),
  ...inGroup('elicitation', elicitation),
  ...inGroup('plan', plans),
  ...inGroup('subagent', subagents),
];
export const PROFILES = ['baseline', 'enhanced'];
export const STATUSES = ['pass', 'fail', 'blocked', 'xfail', 'xpass'];
// Frames sent just after a scenario's last await must still reach the final checks.
const DRAIN_MS = 300;

function namespaceOf(method) {
  const slash = method.indexOf('/');
  return slash === -1 ? method : method.slice(0, slash);
}

/** Baseline: a plain client receives no `_` methods. Enhanced: only namespaces the agent advertised. */
function checkExtensionTraffic(ctx) {
  for (const peer of ctx.peers) {
    const custom = peer
      .incoming()
      .filter(({ message }) => typeof message.method === 'string' && message.method.startsWith('_'));
    const allowed = ctx.profile === 'enhanced' ? ctx.advertisedNamespaces(peer) : new Set();
    const stray = custom
      .map(({ message }) => message.method)
      .filter((method) => !allowed.has(namespaceOf(method)) && !allowed.has(namespaceOf(method).slice(1)));
    check(
      stray.length === 0,
      'A client receives extension methods only after negotiating them',
      () => `${peer.label} received: ${[...new Set(stray)].join(', ')}`,
    );
  }
}

function withTimeout(promise, ms, id) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`scenario ${id} exceeded ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function runOne(scenario, options) {
  const ctx = new ScenarioContext(options.target, options);
  const started = Date.now();
  try {
    await withTimeout(scenario.run(ctx), options.scenarioTimeoutMs ?? 120_000, scenario.id);
    await new Promise((resolve) => setTimeout(resolve, DRAIN_MS));
    expectNoViolations(ctx.peers);
    checkExtensionTraffic(ctx);
    return { id: scenario.id, passed: true, ms: Date.now() - started };
  } catch (error) {
    const violations = ctx.peers.flatMap((peer) => peer.violations.map((v) => `${peer.label}: ${v}`));
    const extra = violations.length ? `\nschema and framing violations seen:\n${violations.join('\n')}` : '';
    // A scenario that broke a rule before hitting the missing method failed on its own.
    const blockedBy = violations.length === 0 ? error.blockedBy : undefined;
    const failure = { id: scenario.id, passed: false, ms: Date.now() - started, message: error.message + extra };
    return blockedBy ? { ...failure, blockedBy } : failure;
  } finally {
    ctx.close();
  }
}

const kindOf = ({ blockedBy }) => (blockedBy ? `blocked by ${blockedBy}` : 'an independent failure');

/** A known-failures entry as `{ reason, blockedBy? }`; a bare string is a reason. */
export function knownEntry(entry) {
  return typeof entry === 'string' ? { reason: entry } : entry;
}

function classify(result, knownFailures) {
  const entry = knownFailures?.[result.id] === undefined ? undefined : knownEntry(knownFailures[result.id]);
  const reason = entry ? { reason: entry.reason } : {};
  if (result.passed) return { ...result, status: entry ? 'xpass' : 'pass', ...reason };
  if (!entry) return { ...result, status: result.blockedBy ? 'blocked' : 'fail' };
  if ((entry.blockedBy ?? null) !== (result.blockedBy ?? null)) {
    const changed = `listed as ${kindOf(entry)}, observed ${kindOf(result)}`;
    return { ...result, status: 'fail', ...reason, message: `${changed}\n${result.message}` };
  }
  return { ...result, status: 'xfail', ...reason };
}

/** The scenarios named by `only` (all when empty) within `groups`, in order; an id outside them is an error. */
export function selectScenarios(only, groups = GROUPS) {
  const unknown = (only ?? []).filter((id) => !SCENARIOS.some((s) => s.id === id));
  if (unknown.length) throw new Error(`unknown scenario id: ${unknown.join(', ')}`);
  const outside = SCENARIOS.filter((s) => only?.includes(s.id) && !groups.includes(s.group));
  if (outside.length) {
    const named = outside.map((s) => `${s.id} (group ${s.group})`).join(', ');
    throw new Error(`${named} is outside fixture group ${groups.join(', ')}`);
  }
  return SCENARIOS.filter((s) => groups.includes(s.group) && (!only?.length || only.includes(s.id)));
}

/** A profile's report over `results`: counts by status, and whether the run passes. */
export function reportOf(profile, results) {
  const count = (status) => results.filter((r) => r.status === status).length;
  const summary = Object.fromEntries(STATUSES.map((status) => [status, count(status)]));
  const ok = summary.fail === 0 && summary.blocked === 0 && summary.xpass === 0;
  return { profile, results, summary, ok };
}

/**
 * Runs the scenarios of the target's fixture `group` (default `standard`) in
 * order and classifies each result. A scenario whose prerequisite method is
 * missing is `blocked`, which fails the run like `fail`. `knownFailures` (id
 * to `{ reason, blockedBy? }`) turns a failure of the listed kind into
 * `xfail`; a different kind fails, and a pass is `xpass`, which fails too.
 */
export async function runScenarios(options) {
  const results = [];
  for (const scenario of selectScenarios(options.only, [options.group ?? 'standard'])) {
    const result = classify(await runOne(scenario, options), options.knownFailures);
    options.onResult?.(result);
    results.push(result);
  }
  return reportOf(options.profile, results);
}

export function formatResult(result) {
  const head = `${result.status.toUpperCase().padEnd(7)} ${result.id} (${result.ms} ms)`;
  const blocked = result.blockedBy ? `\n      blocked by ${result.blockedBy}` : '';
  const reason = (result.reason ? `\n      expected failure: ${result.reason}` : '') + blocked;
  const message = result.message ? `\n      ${result.message.split('\n').join('\n      ')}` : '';
  return head + reason + (result.status === 'xfail' ? '' : message);
}
