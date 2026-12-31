#!/usr/bin/env node
// `pnpm pr:check`: what GitHub checks on this PR, as far as it is affected and fits a shared machine.
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { plan } from './checks.mjs';
import { designState } from './design.mjs';
import { RESUME, designRefresh } from './design-refresh.mjs';
import { github, openPr } from './github.mjs';
import { checkKeys, commitPassed, passes, rememberCommit } from './passes.mjs';
import { isRefreshed, repository } from './repo.mjs';
import { StillWaiting, runStage } from './run-checks.mjs';

const say = (line) => process.stdout.write(`${line}\n`);

function table(rows) {
  const width = Math.max(...rows.map(({ id }) => id.length));
  const result = Math.max(...rows.map((row) => row.result.length));
  return rows.map((row) => `  ${row.id.padEnd(width)}  ${row.result.padEnd(result)}  ${row.seconds} s`).join('\n');
}

async function prepare(root) {
  const { values } = parseArgs({ options: { base: { type: 'string' }, 'no-visible-change': { type: 'boolean' } } });
  const repo = repository(root);
  const dirty = repo.git('status', '--porcelain');
  if (dirty) throw new Error(`Commit or remove these first; the check is of HEAD:\n${dirty}`);
  const open = await openPr(root);
  const baseRef = values.base ?? `origin/${open?.baseRefName ?? 'main'}`;
  repo.git('fetch', '--quiet', 'origin');
  refuseConflicts(repo, baseRef);
  const base = repo.mergeBase(baseRef, 'HEAD');
  const noVisibleChange =
    values['no-visible-change'] || open?.labels.some(({ name }) => name === 'design: none') || false;
  return { root, repo, baseRef, base, noVisibleChange, changed: repo.changed(base, 'HEAD'), notes: [] };
}

/** GitHub runs nothing until the branch merges. Boards both sides captured are captured once more anyway. */
function refuseConflicts(repo, baseRef) {
  try {
    repo.git('merge-tree', '--write-tree', '--name-only', '--no-messages', baseRef, 'HEAD');
  } catch (error) {
    if (error.status !== 1) throw error;
    const files = error.stdout.trim().split('\n').slice(1);
    throw new Error(
      files.every(isRefreshed)
        ? `Only captured boards conflict with ${baseRef}. Run git merge -X theirs ${baseRef}, then pnpm pr:check, which captures them again.`
        : `Merge ${baseRef} first. These files conflict:\n${files.join('\n')}`,
    );
  }
}

/** Checks the boards and, when only a capture is missing, starts one while the other checks go on. */
function design(pr) {
  const state = () => designState(pr.root, pr.changed, pr);
  const stale = () => designState(pr.root, []).stale;
  const refresh = () => designRefresh({ repo: pr.repo, hub: github(pr.root), say, stillStale: stale });
  return { state, refresh };
}

async function runStages(pr, stages, row) {
  const store = passes(pr.repo);
  const keyOf = checkKeys(pr.repo, 'HEAD', pr.changed);
  const checks = stages.flatMap((stage) => stage.checks);
  const passed = new Set(checks.filter((check) => !check.always && store.has(keyOf(check))));
  const building = checks.find((check) => check.always);
  const buildNeeded = checks.some(
    (check) => !check.always && !passed.has(check) && check.areas?.some((area) => building?.areas.includes(area)),
  );
  const known = (check) => (check.always ? !buildNeeded : passed.has(check));
  const logs = join(pr.repo.git('rev-parse', '--absolute-git-dir'), 'pr-check');
  const { state, refresh } = design(pr);
  let capture;
  for (const [index, stage] of stages.entries()) {
    say(`\n${stage.name}`);
    row(...(await runStage(stage, pr, { store, keyOf, known, logs, say })));
    if (index === 0) {
      const { problems, uncovered, stale } = state();
      if (problems.length || (uncovered.length && !stale.length)) {
        say(`design failed\n  ${[...problems, ...uncovered].join('\n  ')}`);
        row({ id: 'design', result: 'failed', seconds: 0 });
      }
      capture = stale.length > 0;
    }
    if (row.failed()) return void (index > 1 && capture && (await refresh().abandon()));
    if (index === 1 && capture) capture = await refresh().start();
  }
  await finishDesign(pr, capture, { state, refresh, row });
}

async function finishDesign(pr, capture, { state, refresh, row }) {
  const started = Date.now();
  if (capture) {
    if (!(await refresh().finish(capture))) throw new StillWaiting(RESUME);
    pr.changed = pr.repo.changed(pr.base, 'HEAD');
  }
  const { problems, uncovered, stale } = state();
  const left = [...problems, ...uncovered, ...stale];
  if (left.length) say(`design failed\n  ${left.join('\n  ')}`);
  const result = left.length ? 'failed' : capture ? 'refreshed and committed' : 'passed';
  row({ id: 'design', result, seconds: Math.round((Date.now() - started) / 1000) });
}

async function main() {
  const root = repository(process.cwd()).git('rev-parse', '--show-toplevel');
  const pr = await prepare(root);
  const store = passes(pr.repo);
  const { stages, onGitHub } = plan(pr.changed.map(({ path }) => path));
  if (commitPassed(pr.repo, store, 'HEAD')) return say('These files already passed. Push when you are ready.');

  const rows = [];
  const row = (...added) => rows.push(...added);
  row.failed = () => rows.some(({ result }) => result === 'failed');
  say(`${pr.changed.length} changed files since ${pr.baseRef} (${pr.base.slice(0, 9)})`);
  try {
    await runStages(pr, stages, row);
  } finally {
    if (rows.length) say(`\n${table(rows)}\n  total ${Math.round(process.uptime())} s`);
  }
  for (const line of pr.notes) say(line);
  if (onGitHub.length) say(`Left to GitHub: ${onGitHub.join('; ')}.`);
  if (row.failed()) {
    say('Not ready. Fix the failures above, commit and run pnpm pr:check again.');
    process.exitCode = 1;
  } else {
    rememberCommit(pr.repo, store, 'HEAD', pr.baseRef);
    say('Ready to push.');
  }
}

try {
  await main();
} catch (error) {
  const waiting = error instanceof StillWaiting;
  const message =
    error.message ||
    'Stopped before the ten-minute limit of an agent. Run pnpm pr:check again; what passed is remembered.';
  process.stderr.write(`${message}\n`);
  process.exitCode = waiting ? 75 : 1;
}
