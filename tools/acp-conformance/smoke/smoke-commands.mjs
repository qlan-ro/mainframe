// `smoke` (against a running disposable daemon) and `run` (start one, drive it, stop it).

import { writeFileSync } from 'node:fs';
import { formatJson } from '../lib/json-format.mjs';
import { print } from '../lib/output.mjs';
import { readJson } from '../lib/pin.mjs';
import { ProtocolSchema } from '../lib/protocol.mjs';
import { startDisposableDaemon } from './env.mjs';
import { assertDisposable } from './guard.mjs';
import { formatResult, knownEntry, runScenarios, SCENARIOS } from './runner.mjs';
import { openSocket, redact } from './transport.mjs';

function loadEnhancements(path) {
  const file = readJson(path);
  const meta = file.clientCapabilities?._meta;
  if (!meta || typeof meta !== 'object' || Object.keys(meta).length === 0) {
    throw new Error(`${path}: clientCapabilities._meta must name at least one extension namespace`);
  }
  return file;
}

/** The id-to-entry map of a known-failures file; an unknown id or a malformed entry is an error. */
export function loadKnownFailures(path) {
  const { failures } = readJson(path);
  const stale = Object.keys(failures ?? {}).filter((id) => !SCENARIOS.some((s) => s.id === id));
  if (stale.length) throw new Error(`${path}: unknown scenario ids ${stale.join(', ')}`);
  const malformed = Object.entries(failures ?? {}).filter(([, raw]) => {
    const entry = knownEntry(raw);
    const blockedOk = entry?.blockedBy === undefined || typeof entry.blockedBy === 'string';
    return typeof entry?.reason !== 'string' || !blockedOk;
  });
  if (malformed.length) throw new Error(`${path}: entries need a string reason: ${malformed.map(([id]) => id)}`);
  return failures;
}

const scrub = (text, root) => text.split(root).join('<root>');

function profilesFor(options) {
  const profiles = [{ profile: 'baseline', enhancements: null }];
  if (options.enhanced) profiles.push({ profile: 'enhanced', enhancements: loadEnhancements(options.enhanced) });
  return profiles;
}

async function driveTarget(target, options, log) {
  assertDisposable(target);
  const protocol = ProtocolSchema.pinned();
  const knownFailures = options.knownFailures ? loadKnownFailures(options.knownFailures) : undefined;
  if (knownFailures) log(`comparing with the recorded failures in ${options.knownFailures}; this is not a pass`);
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
    const { pass, fail, blocked, xfail, xpass } = report.summary;
    log(
      `== ${profile}: ${pass} passed, ${fail} failed, ${blocked} blocked, ` +
        `${xfail} expected failures, ${xpass} unexpected passes`,
    );
    reports.push(report);
  }
  if (options.report) {
    const json = formatJson({ target: redact(target.url), reports });
    writeFileSync(options.report, target.root ? scrub(json, target.root) : json);
  }
  return reports.every((report) => report.ok) ? 0 : 1;
}

/** Drives a daemon somebody else started; the guard decides whether it may. */
export function smoke(options, log = print) {
  const target = {
    url: options.url,
    root: options.root,
    cwd: options.cwd,
    otherCwd: options.otherCwd,
    ...(options.unregisteredCwd ? { unregisteredCwd: options.unregisteredCwd } : {}),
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
    const calls = env.stubCalls();
    log(
      `provider CLI stubs refused ${calls.length} call(s)${calls.length ? `: ${[...new Set(calls)].join('; ')}` : ''}`,
    );
    await env.stop({ keep: options.keep || code !== 0 });
    if (options.keep || code !== 0) log(`kept run root for inspection: ${env.target.root}`);
  }
  return code;
}
