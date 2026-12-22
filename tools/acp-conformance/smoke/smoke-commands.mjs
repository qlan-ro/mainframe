// `smoke` (against a running disposable daemon) and `run` (start one per
// fixture group, drive it, stop it).

import { writeFileSync } from 'node:fs';
import { formatJson } from '../lib/json-format.mjs';
import { print } from '../lib/output.mjs';
import { readJson } from '../lib/pin.mjs';
import { ProtocolSchema } from '../lib/protocol.mjs';
import { startDisposableDaemon } from './env.mjs';
import { assertDisposable } from './guard.mjs';
import { formatResult, GROUPS, knownEntry, reportOf, runScenarios, SCENARIOS, selectScenarios } from './runner.mjs';
import { openSocket, redact } from './transport.mjs';

function loadEnhancements(path) {
  const file = readJson(path);
  const meta = file.clientCapabilities?._meta;
  if (!meta || typeof meta !== 'object' || Object.keys(meta).length === 0) {
    throw new Error(`${path}: clientCapabilities._meta must name at least one extension namespace`);
  }
  return file;
}

function checkGroups(path, groups) {
  const unknown = Array.isArray(groups) ? groups.filter((g) => !GROUPS.includes(g)) : ['(not a list)'];
  if (unknown.length || groups.length === 0) throw new Error(`${path}: groups must list fixture groups of ${GROUPS}`);
}

/**
 * A known-failures file: the id-to-entry map, and the fixture groups the
 * record covers (`groups`, every group when absent). An unknown id, an id
 * outside those groups or a malformed entry is an error.
 */
export function readKnownFailures(path) {
  const { failures = {}, groups = GROUPS } = readJson(path);
  checkGroups(path, groups);
  const stale = Object.keys(failures).filter((id) => !SCENARIOS.some((s) => s.id === id));
  if (stale.length) throw new Error(`${path}: unknown scenario ids ${stale.join(', ')}`);
  const outside = SCENARIOS.filter((s) => s.id in failures && !groups.includes(s.group)).map((s) => s.id);
  if (outside.length) throw new Error(`${path}: ${outside.join(', ')} lie outside the groups it covers`);
  const malformed = Object.entries(failures).filter(([, raw]) => {
    const entry = knownEntry(raw);
    const blockedOk = entry?.blockedBy === undefined || typeof entry.blockedBy === 'string';
    return typeof entry?.reason !== 'string' || !blockedOk;
  });
  if (malformed.length) throw new Error(`${path}: entries need a string reason: ${malformed.map(([id]) => id)}`);
  return { failures, groups };
}

function profilesFor(options) {
  const profiles = [{ profile: 'baseline', enhancements: null }];
  if (options.enhanced) profiles.push({ profile: 'enhanced', enhancements: loadEnhancements(options.enhanced) });
  return profiles;
}

const tally = ({ pass, fail, blocked, xfail, xpass }) =>
  `${pass} passed, ${fail} failed, ${blocked} blocked, ${xfail} expected failures, ${xpass} unexpected passes`;

/** Drives one fixture group's scenarios on `target`, every profile in turn; returns a report per profile. */
async function driveTarget(target, group, options, log) {
  assertDisposable(target);
  const protocol = ProtocolSchema.pinned();
  const schema = `ACP schema ${protocol.revision.slice(0, 12)}`;
  const reports = [];
  for (const { profile, enhancements } of profilesFor(options)) {
    log(`\n== ${group} group, ${profile} profile against ${redact(target.url)} (${schema})`);
    const report = await runScenarios({
      target,
      protocol,
      profile,
      enhancements,
      group,
      knownFailures: options.known?.failures,
      only: options.only,
      connect: openSocket,
      timeoutMs: options.timeoutMs,
      onResult: (result) => log(formatResult(result)),
    });
    log(`== ${group} group, ${profile}: ${tally(report.summary)}`);
    reports.push(report);
  }
  return reports;
}

/** One report per profile over every group's results, in run order. */
function mergeReports(runs) {
  const profiles = [...new Set(runs.flatMap((run) => run.reports.map((r) => r.profile)))];
  return profiles.map((profile) =>
    reportOf(
      profile,
      runs.flatMap((run) => run.reports.filter((r) => r.profile === profile).flatMap((r) => r.results)),
    ),
  );
}

function writeReport(path, runs, reports) {
  if (!path) return;
  const targets = Object.fromEntries(runs.map((run) => [run.group, redact(run.target.url)]));
  let json = formatJson({ target: Object.values(targets)[0], targets, reports });
  for (const { target } of runs) if (target.root) json = json.split(target.root).join('<root>');
  writeFileSync(path, json);
}

function readComparison(options, log) {
  if (!options.knownFailures) return undefined;
  const known = readKnownFailures(options.knownFailures);
  log(
    `comparing with the recorded failures in ${options.knownFailures}, which covers fixture groups ` +
      `${known.groups.join(', ')}; this is not a pass`,
  );
  return known;
}

/** Drives a daemon somebody else started for fixture `group` (default `standard`); the guard decides whether it may. */
export async function smoke(options, log = print) {
  const group = options.group ?? 'standard';
  if (!GROUPS.includes(group)) throw new Error(`unknown fixture group "${group}"; known groups: ${GROUPS.join(', ')}`);
  const known = readComparison(options, log);
  if (known && !known.groups.includes(group))
    throw new Error(`${options.knownFailures} covers fixture groups ${known.groups.join(', ')}, not ${group}`);
  const target = {
    url: options.url,
    root: options.root,
    cwd: options.cwd,
    otherCwd: options.otherCwd,
    ...(options.unregisteredCwd ? { unregisteredCwd: options.unregisteredCwd } : {}),
    expectedReply: options.expectedReply,
    ...(options.http ? { pairing: { httpBase: options.http } } : {}),
  };
  const reports = await driveTarget(target, group, { ...options, known }, log);
  writeReport(options.report, [{ group, target, reports }], reports);
  return reports.every((report) => report.ok) ? 0 : 1;
}

/** Starts a disposable daemon for `group`, drives its scenarios, stops it; keeps the root unless all passed. */
async function runGroup(group, only, options, log) {
  const env = await startDisposableDaemon({ daemonPath: options.daemon, turnMs: options.turnMs, group });
  log(`disposable daemon: ${env.target.root} (group ${group}, log ${env.log})`);
  let reports = [];
  try {
    reports = await driveTarget(env.target, group, { ...options, only }, log);
  } finally {
    const calls = env.stubCalls();
    log(
      `provider CLI stubs refused ${calls.length} call(s)${calls.length ? `: ${[...new Set(calls)].join('; ')}` : ''}`,
    );
    const keep = options.keep || reports.length === 0 || !reports.every((report) => report.ok);
    await env.stop({ keep });
    if (keep) log(`kept run root for inspection: ${env.target.root}`);
  }
  return { group, target: env.target, reports };
}

/** Starts one disposable daemon per fixture group the selection needs, from a build output, and drives each. */
export async function run(options, log = print) {
  const known = readComparison(options, log);
  const selected = selectScenarios(options.only, known?.groups ?? GROUPS);
  const runs = [];
  for (const group of GROUPS.filter((g) => selected.some((s) => s.group === g))) {
    const ids = selected.filter((s) => s.group === group).map((s) => s.id);
    runs.push(await runGroup(group, options.only?.length ? ids : undefined, { ...options, known }, log));
  }
  const reports = mergeReports(runs);
  if (runs.length > 1) for (const report of reports) log(`== all groups, ${report.profile}: ${tally(report.summary)}`);
  writeReport(options.report, runs, reports);
  return reports.every((report) => report.ok) ? 0 : 1;
}
