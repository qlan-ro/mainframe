import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../workflows/pr-release-gate.yml', import.meta.url), 'utf8');
const callerIf = workflow
  .match(/^  e2e-mock:\n    needs: suites\n    if: >-\n((?:      .+\n)+)/m)?.[1]
  .trim()
  .replace(/\s+/g, ' ')
  .replace(/^\$\{\{ /, '')
  .replace(/ \}\}$/, '');
const mode = workflow
  .match(/^      mode: >-\n((?:        .+\n)+)/m)?.[1]
  .trim()
  .replace(/\s+/g, ' ')
  .replace(/^\$\{\{ /, '')
  .replace(/ \}\}$/, '');

assert.ok(callerIf, 'mock caller condition must be present');
assert.ok(mode, 'mock caller mode must be present');

function decision({
  action = 'synchronize',
  label = '',
  ref = 'feature',
  repo = 'qlan-ro/mainframe',
  suites = 'skipped',
  cancelled = false,
} = {}) {
  const github = {
    event: { action, label: { name: label }, pull_request: { head: { repo: { full_name: repo } } } },
    head_ref: ref,
    repository: 'qlan-ro/mainframe',
  };
  const needs = { suites: { result: suites } };
  const invoke = (expression) =>
    Function('github', 'needs', 'cancelled', `return (${expression})`)(github, needs, () => cancelled);
  return invoke(callerIf) ? { check: 'e2e-mock / e2e-mock', mode: invoke(mode) } : { check: 'e2e-mock' };
}

const version = { ref: 'changeset-release/main' };
for (const [name, event, expected] of [
  ['new version head', version, { check: 'e2e-mock' }],
  ['reopened version head', { ...version, action: 'reopened' }, { check: 'e2e-mock' }],
  ['unrelated version label', { ...version, action: 'labeled', label: 'other' }, { check: 'e2e-mock' }],
  [
    'version label after full suites pass',
    { ...version, action: 'labeled', label: 'run-e2e', suites: 'success' },
    { check: 'e2e-mock / e2e-mock', mode: 'run' },
  ],
  [
    'version label after full suites fail',
    { ...version, action: 'labeled', label: 'run-e2e', suites: 'failure' },
    { check: 'e2e-mock / e2e-mock', mode: 'block' },
  ],
  [
    'canceled version run',
    { ...version, action: 'labeled', label: 'run-e2e', suites: 'success', cancelled: true },
    { check: 'e2e-mock' },
  ],
  ['ordinary PR', {}, { check: 'e2e-mock / e2e-mock', mode: 'skip' }],
  ['ordinary run-e2e label', { action: 'labeled', label: 'run-e2e' }, { check: 'e2e-mock / e2e-mock', mode: 'run' }],
  ['ordinary unrelated label', { action: 'labeled', label: 'other' }, { check: 'e2e-mock' }],
  [
    'fork using version branch name',
    { ...version, repo: 'other/mainframe' },
    { check: 'e2e-mock / e2e-mock', mode: 'skip' },
  ],
  [
    'fork run-e2e label',
    { ...version, repo: 'other/mainframe', action: 'labeled', label: 'run-e2e' },
    { check: 'e2e-mock / e2e-mock', mode: 'run' },
  ],
]) {
  test(name, () => assert.deepEqual(decision(event), expected));
}
