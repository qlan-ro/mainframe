// `smoke` (against a running disposable daemon) and `run` (start one, drive it, stop it).

import { writeFileSync } from 'node:fs';
import { formatJson } from '../lib/json-format.mjs';
import { print } from '../lib/output.mjs';
import { readJson } from '../lib/pin.mjs';
import { ProtocolSchema } from '../lib/protocol.mjs';
import { startDisposableDaemon } from './env.mjs';
import { assertDisposable } from './guard.mjs';
import { formatResult, runScenarios, SCENARIOS } from './runner.mjs';
import { openSocket, redact } from './transport.mjs';

function loadEnhancements(path) {
  const file = readJson(path);
  const meta = file.clientCapabilities?._meta;
  if (!meta || typeof meta !== 'object' || Object.keys(meta).length === 0) {
    throw new Error(`${path}: clientCapabilities._meta must name at least one extension namespace`);
  }
  return file;
}

/** The id-to-reason map of a known-failures file; an id that names no scenario is an error. */
export function loadKnownFailures(path) {
  const { failures } = readJson(path);
  const stale = Object.keys(failures ?? {}).filter((id) => !SCENARIOS.some((s) => s.id === id));
  if (stale.length) throw new Error(`${path}: unknown scenario ids ${stale.join(', ')}`);
  return failures;
}

function profilesFor(options) {
  const profiles = [{ profile: 'baseline', enhancements: null }];
  if (options.enhanced) profiles.push({ profile: 'enhanced', enhancements: loadEnhancements(options.enhanced) });
  return profiles;
}

async function driveTarget(target, options, log) {
  assertDisposable(target);
  const protocol = ProtocolSchema.pinned();
  const knownFailures = options.knownFailures ? loadKnownFailures(options.knownFailures) : undefined;
  const reports = [];
  for (const { profile, enhancements } of profilesFor(options)) {
    log(`\n== ${profile} profile against ${redact(target.url)} (ACP schema ${protocol.revision.slice(0, 12)})`);
    const report = await runScenarios({
      target,
      protocol,
      profile,
      enhancements,
      knownFailures,
      only: options.only,
      connect: openSocket,
      timeoutMs: options.timeoutMs,
      onResult: (result) => log(formatResult(result)),
    });
    const { pass, fail, xfail, xpass } = report.summary;
    log(`== ${profile}: ${pass} passed, ${fail} failed, ${xfail} expected failures, ${xpass} unexpected passes`);
    reports.push(report);
  }
  if (options.report) writeFileSync(options.report, formatJson({ target: redact(target.url), reports }));
  return reports.every((report) => report.ok) ? 0 : 1;
}

/** Drives a daemon somebody else started; the guard decides whether it may. */
export function smoke(options, log = print) {
  const target = {
    url: options.url,
    root: options.root,
    cwd: options.cwd,
    otherCwd: options.otherCwd,
    expectedReply: options.expectedReply,
    ...(options.http ? { pairing: { httpBase: options.http } } : {}),
  };
  return driveTarget(target, options, log);
}

/** Starts a disposable daemon from a build output, drives it, stops it. */
export async function run(options, log = print) {
  const env = await startDisposableDaemon({ daemonPath: options.daemon, turnMs: options.turnMs });
  log(`disposable daemon: ${env.target.root} (log ${env.log})`);
  let code = 1;
  try {
    code = await driveTarget(env.target, options, log);
  } finally {
    await env.stop({ keep: options.keep || code !== 0 });
    if (options.keep || code !== 0) log(`kept run root for inspection: ${env.target.root}`);
  }
  return code;
}
