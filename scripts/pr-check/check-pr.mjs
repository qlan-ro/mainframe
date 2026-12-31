import { join } from 'node:path';

import { AFTER_CAPTURE } from './checks.mjs';
import { RESUME, designRefresh } from './design-refresh.mjs';
import { checkKeys, passes, rememberCommit } from './passes.mjs';
import { isRefreshed, repository } from './repo.mjs';
import { StillWaiting, runStage } from './run-checks.mjs';

function table(rows) {
  const width = Math.max(...rows.map(({ id }) => id.length));
  const result = Math.max(...rows.map((row) => row.result.length));
  return rows.map((row) => `  ${row.id.padEnd(width)}  ${row.result.padEnd(result)}  ${row.seconds} s`).join('\n');
}

async function prepare({ root, hub, base: wanted, noVisibleChange }) {
  const repo = repository(root);
  const head = repo.git('rev-parse', 'HEAD');
  repo.requireExactly(head);
  const open = await hub.openPr();
  const baseRef = wanted ?? `origin/${open?.baseRefName ?? 'main'}`;
  repo.git('fetch', '--quiet', 'origin');
  refuseConflicts(repo, baseRef, head);
  const base = repo.mergeBase(baseRef, head);
  if (base === head) throw new Error(`${baseRef} already holds this commit, so there is nothing to check.`);
  return {
    root,
    repo,
    head,
    baseRef,
    base,
    noVisibleChange: noVisibleChange || open?.labels.some(({ name }) => name === 'design: none') || false,
    changed: repo.changed(base, head),
  };
}

/** GitHub runs nothing until the branch merges. Boards both sides captured are captured once more anyway. */
function refuseConflicts(repo, baseRef, head) {
  try {
    repo.git('merge-tree', '--write-tree', '--name-only', '--no-messages', baseRef, head);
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

/** What passed before and need not run again. */
function remembered(checks, store, keyOf) {
  const passed = new Map(checks.map((check) => [check, store.get(keyOf(check))]));
  const building = checks.find((check) => check.builds);
  const buildNeeded = checks.some(
    (check) => check !== building && !passed.get(check) && check.areas?.some((area) => building?.areas.includes(area)),
  );
  return (check) => (check.builds && !buildNeeded ? {} : passed.get(check));
}

/** Runs the stages up to the first that fails, then captures stale boards. Adds a row per check to `rows`. */
async function runStages(pr, stages, rows, { hub, say, staleBoards, store }) {
  const keyOf = checkKeys(pr.repo, pr.head, pr.changed);
  const known = remembered(
    stages.flatMap((stage) => stage.checks),
    store,
    keyOf,
  );
  const logs = join(pr.repo.git('rev-parse', '--absolute-git-dir'), 'pr-check');
  const run = async (stage) => {
    say(`\n${stage.name}`);
    const added = await runStage(stage, pr, { store, keyOf, known, logs, say });
    rows.push(...added);
    return added.every(({ result }) => result !== 'failed');
  };
  for (const stage of stages) if (!(await run(stage))) return false;
  if (!staleBoards().length) return true;

  const started = Date.now();
  const refresh = designRefresh({ repo: pr.repo, hub, say, stillStale: staleBoards });
  const commit = await refresh.finish(await refresh.start());
  if (!commit) throw new StillWaiting(RESUME);
  pr.head = commit;
  rows.push({ id: 'boards', result: 'captured and committed', seconds: Math.round((Date.now() - started) / 1000) });
  return run(AFTER_CAPTURE);
}

/**
 * Checks HEAD of `root` and remembers the commit when everything passed. `planFor` gives the stages for the changed
 * paths, `staleBoards` lists the desktop boards that need a capture. Returns whether the commit may be pushed.
 */
export async function checkPr({ planFor, say, ...options }) {
  const pr = await prepare(options);
  const { stages, onGitHub } = planFor(pr.changed.map(({ path }) => path));
  const store = passes(pr.repo);
  const rows = [];
  say(`${pr.changed.length} changed files since ${pr.baseRef} (${pr.base.slice(0, 9)})`);
  let ready;
  try {
    ready = await runStages(pr, stages, rows, { ...options, say, store });
  } finally {
    if (rows.length) say(`\n${table(rows)}\n  total ${Math.round(process.uptime())} s`);
  }
  const left = [...rows.flatMap((row) => row.left ?? []), ...onGitHub];
  if (left.length) say(`Left to GitHub:\n${left.map((line) => `  ${line}`).join('\n')}`);
  if (!ready) {
    say('Not ready. Fix the failures above, commit and run pnpm pr:check again.');
    return false;
  }
  pr.repo.requireExactly(pr.head);
  rememberCommit(pr.repo, store, pr.head, pr.baseRef);
  say(`Ready to push ${pr.head.slice(0, 9)}.`);
  return true;
}
