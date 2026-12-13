import { ScenarioContext } from './context.mjs';
import { check, expectNoViolations } from './expect.mjs';
import discovery from './scenarios/discovery.mjs';
import handshake from './scenarios/handshake.mjs';
import lifecycle from './scenarios/lifecycle.mjs';
import pairing from './scenarios/pairing.mjs';
import prompts from './scenarios/prompts.mjs';
import resume from './scenarios/resume.mjs';
import sessions from './scenarios/sessions.mjs';

export const SCENARIOS = [...pairing, ...handshake, ...sessions, ...prompts, ...resume, ...lifecycle, ...discovery];
export const PROFILES = ['baseline', 'enhanced'];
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
    return { id: scenario.id, passed: false, ms: Date.now() - started, message: error.message + extra };
  } finally {
    ctx.close();
  }
}

function classify(result, knownFailures) {
  const reason = knownFailures?.[result.id];
  if (result.passed) return { ...result, status: reason ? 'xpass' : 'pass', ...(reason ? { reason } : {}) };
  return { ...result, status: reason ? 'xfail' : 'fail', ...(reason ? { reason } : {}) };
}

export function selectScenarios(only) {
  if (!only?.length) return SCENARIOS;
  const unknown = only.filter((id) => !SCENARIOS.some((s) => s.id === id));
  if (unknown.length) throw new Error(`unknown scenario id: ${unknown.join(', ')}`);
  return SCENARIOS.filter((s) => only.includes(s.id));
}

/**
 * Runs the scenarios in order and classifies each result. `knownFailures`
 * (id to reason) turns an expected failure into `xfail` and an unexpected
 * pass into `xpass`, which fails the run so the list gets pruned.
 */
export async function runScenarios(options) {
  const results = [];
  for (const scenario of selectScenarios(options.only)) {
    const result = classify(await runOne(scenario, options), options.knownFailures);
    options.onResult?.(result);
    results.push(result);
  }
  const count = (status) => results.filter((r) => r.status === status).length;
  const summary = { pass: count('pass'), fail: count('fail'), xfail: count('xfail'), xpass: count('xpass') };
  return { profile: options.profile, results, summary, ok: summary.fail === 0 && summary.xpass === 0 };
}

export function formatResult(result) {
  const head = `${result.status.toUpperCase().padEnd(5)} ${result.id} (${result.ms} ms)`;
  const reason = result.reason ? `\n      expected failure: ${result.reason}` : '';
  const message = result.message ? `\n      ${result.message.split('\n').join('\n      ')}` : '';
  return head + reason + (result.status === 'xfail' ? '' : message);
}
