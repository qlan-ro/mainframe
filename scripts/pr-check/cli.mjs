#!/usr/bin/env node
// `pnpm pr:check`: what GitHub checks on this PR, as far as it is affected and fits a shared machine.
import { parseArgs } from 'node:util';

import { checkInstances } from '../../design/tools/instances.mjs';
import { checkPr } from './check-pr.mjs';
import { plan } from './checks.mjs';
import { github } from './github.mjs';
import { repository } from './repo.mjs';
import { StillWaiting } from './run-checks.mjs';

try {
  const { values } = parseArgs({ options: { base: { type: 'string' }, 'no-visible-change': { type: 'boolean' } } });
  const root = repository(process.cwd()).git('rev-parse', '--show-toplevel');
  const ready = await checkPr({
    root,
    base: values.base,
    noVisibleChange: values['no-visible-change'],
    hub: github(root),
    planFor: plan,
    staleBoards: () => checkInstances(root).stale,
    say: (line) => process.stdout.write(`${line}\n`),
  });
  process.exitCode = ready ? 0 : 1;
} catch (error) {
  const message =
    error.message ||
    'Stopped before the ten-minute limit of an agent. Run pnpm pr:check again; what passed is remembered.';
  process.stderr.write(`${message}\n`);
  process.exitCode = error instanceof StillWaiting ? 75 : 1;
}
