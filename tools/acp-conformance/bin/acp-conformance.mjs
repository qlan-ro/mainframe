#!/usr/bin/env node
// Entry point. See ../README.md for every command.

import { parseArgs } from 'node:util';
import { print } from '../lib/output.mjs';
import { drift, upgrade, verify, writeInventory } from '../lib/spec-commands.mjs';
import { SCENARIOS } from '../smoke/runner.mjs';
import { run, smoke } from '../smoke/smoke-commands.mjs';

const USAGE = `usage: acp-conformance <command> [options]

  verify                          check vendored schema digests, inventory and the 24 update examples
  drift --rev <sha> | --dir <dir> diff methods, update variants and fields against the pin (exit 1 on drift)
        [--json <file>]
  upgrade --rev <sha> --release <label> [--accept-drift]
                                  re-pin to another upstream revision
  inventory --write               regenerate pin/inventory.json from the vendored schema
  list                            print scenario ids with their fixture group and spec anchor
  smoke --url <ws> --root <dir> --cwd <dir> --other-cwd <dir> [--unregistered-cwd <dir>]
        [--http <base>] [--expected-reply <text>] [--group <name>]
                                  drive a disposable daemon someone else started for one fixture
                                  group (default standard)
  run --daemon <binary> [--keep] [--turn-ms <n>]
                                  start a disposable daemon per fixture group from a build output,
                                  drive each and stop it
  smoke/run options: [--enhanced <file>] [--only <id,id>] [--known-failures <file>] [--report <file>]
                     [--timeout-ms <n>]
  smoke and run refuse to start unless ACP_CONFORMANCE_DISPOSABLE=1.`;

const OPTIONS = {
  rev: { type: 'string' },
  dir: { type: 'string' },
  json: { type: 'string' },
  release: { type: 'string' },
  'accept-drift': { type: 'boolean' },
  write: { type: 'boolean' },
  url: { type: 'string' },
  root: { type: 'string' },
  cwd: { type: 'string' },
  'other-cwd': { type: 'string' },
  'unregistered-cwd': { type: 'string' },
  http: { type: 'string' },
  'expected-reply': { type: 'string' },
  daemon: { type: 'string' },
  keep: { type: 'boolean' },
  'turn-ms': { type: 'string' },
  enhanced: { type: 'string' },
  only: { type: 'string' },
  'known-failures': { type: 'string' },
  report: { type: 'string' },
  'timeout-ms': { type: 'string' },
  group: { type: 'string' },
  help: { type: 'boolean' },
};

function smokeOptions(values) {
  return {
    url: values.url,
    root: values.root,
    cwd: values.cwd,
    otherCwd: values['other-cwd'],
    unregisteredCwd: values['unregistered-cwd'],
    http: values.http,
    expectedReply: values['expected-reply'],
    daemon: values.daemon,
    keep: values.keep,
    turnMs: values['turn-ms'] ? Number(values['turn-ms']) : undefined,
    enhanced: values.enhanced,
    only: values.only?.split(',').filter(Boolean),
    knownFailures: values['known-failures'],
    report: values.report,
    timeoutMs: values['timeout-ms'] ? Number(values['timeout-ms']) : undefined,
    group: values.group,
  };
}

async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  const [command] = positionals;
  if (!command || values.help) return void print(USAGE);
  switch (command) {
    case 'verify':
      return verify();
    case 'drift':
      if (!values.rev && !values.dir) throw new Error('drift needs --rev <sha> or --dir <dir>');
      return drift({ rev: values.rev, dir: values.dir, json: values.json });
    case 'upgrade':
      return upgrade({ rev: values.rev, release: values.release, acceptDrift: values['accept-drift'] });
    case 'inventory':
      if (!values.write) throw new Error('inventory needs --write');
      return writeInventory();
    case 'list':
      for (const scenario of SCENARIOS)
        print(`${scenario.id.padEnd(30)} ${scenario.group.padEnd(18)} ${scenario.spec}`);
      return 0;
    case 'smoke':
      return smoke(smokeOptions(values));
    case 'run':
      if (!values.daemon) throw new Error('run needs --daemon <path to a built mainframe-daemon>');
      if (values.group) throw new Error('run starts a daemon for every group it needs; select scenarios with --only');
      return run(smokeOptions(values));
    default:
      throw new Error(`unknown command "${command}"\n${USAGE}`);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code ?? 0;
  },
  (error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  },
);
