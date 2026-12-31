#!/usr/bin/env node
// `pnpm design:refresh`: captures the desktop boards of HEAD on GitHub and commits them here.
// The temporary branch and GitHub's run list are the only state, so a second call continues the first.
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

import { github } from './github.mjs';
import { REFRESHED, isRefreshed, repository } from './repo.mjs';
import { outOfTime } from './time.mjs';

async function appeared(list, pause, known = []) {
  for (let tries = 0; tries < 12; tries++) {
    const run = (await list()).find(({ id }) => !known.includes(id));
    if (run) return run;
    await sleep(pause / 3);
  }
  return undefined;
}

/** The finished run, or undefined when time ran out first. */
async function ended({ hub, say, pause, expired }, run) {
  let shown;
  while (run.status !== 'completed') {
    if (expired()) return undefined;
    const progress = await hub.progress(run.id);
    if (progress !== shown) say(progress);
    shown = progress;
    await sleep(pause);
    run = await hub.run(run.id);
  }
  return run;
}

/** Commits the boards on top of `head` and returns the new commit. */
function commit(repo, patch, { head, stillStale }) {
  const outside = repo
    .git('apply', '--numstat', '-z', patch)
    .split('\0')
    .filter(Boolean)
    .map((line) => line.split('\t')[2])
    .filter((path) => !isRefreshed(path));
  if (outside.length) throw new Error(`The capture changed other files: ${outside.join(', ')}`);
  repo.requireExactly(head);
  repo.git('apply', '--index', '--whitespace=nowarn', patch);
  const stale = stillStale();
  if (stale.length) {
    repo.git('apply', '--index', '--whitespace=nowarn', '--reverse', patch);
    throw new Error(`The new boards do not match this commit:\n  ${stale.join('\n  ')}`);
  }
  repo.git('commit', '--quiet', '-m', 'Refresh the desktop boards', '--only', '--', ...REFRESHED);
  if (repo.git('rev-parse', 'HEAD^') !== head)
    throw new Error('Another commit was made meanwhile. Run the command again.');
  return repo.git('rev-parse', 'HEAD');
}

async function take({ repo, hub, stillStale }, run, head) {
  const folder = mkdtempSync(join(tmpdir(), 'mainframe-refresh-'));
  try {
    await hub.download(run.id, folder);
    const revision = readFileSync(join(folder, 'revision.txt'), 'utf8').trim();
    if (revision !== head) throw new Error(`The capture is of ${revision.slice(0, 9)}, not of ${head.slice(0, 9)}.`);
    return commit(repo, join(folder, 'desktop.patch'), { head, stillStale });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export function designRefresh({ repo, hub, say, stillStale, pause = 15_000, expired = outOfTime }) {
  const head = repo.git('rev-parse', 'HEAD');
  const branch = repo.git('branch', '--show-current');
  if (!branch) throw new Error('Switch to the branch of the PR first.');
  const ref = `design-refresh/${branch}`;
  const held = () => repo.git('ls-remote', 'origin', `refs/heads/${ref}`).split('\t')[0];
  const list = () => hub.runs(ref, head);
  const lease = `--force-with-lease=refs/heads/${ref}:${head}`;
  const drop = () => held() === head && repo.git('push', '--quiet', lease, 'origin', '--delete', `refs/heads/${ref}`);

  /** Starts a capture of HEAD, or finds the one an earlier call started. */
  async function start() {
    const runs = await list();
    const done = runs.find(({ conclusion }) => conclusion === 'success');
    if (done) return done;
    const current = held();
    if (current === head) {
      const run = await appeared(list, pause);
      if (run) return run;
    } else if (current) await hub.cancel(ref);
    repo.git('push', '--quiet', '--force', 'origin', `${head}:refs/heads/${ref}`);
    await hub.dispatch(ref);
    const run = await appeared(
      list,
      pause,
      runs.map(({ id }) => id),
    );
    if (!run) throw new Error('GitHub did not start the capture. Run pnpm design:refresh again.');
    say(`Capturing the boards on GitHub: ${run.url}`);
    return run;
  }

  /** The commit of the new boards, or undefined when time ran out first. */
  async function finish(started) {
    const run = await ended({ hub, say, pause, expired }, started);
    if (!run) return undefined;
    try {
      if (run.conclusion !== 'success') {
        throw new Error(`The capture ended as ${run.conclusion}: ${await hub.failedJobs(run.id)}\n${run.url}`);
      }
      return await take({ repo, hub, stillStale }, run, head);
    } finally {
      drop();
    }
  }

  return { start, finish };
}

export const RESUME = 'GitHub is still capturing. Run the same command again to continue.';

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const say = (line) => process.stdout.write(`${line}\n`);
  // Needs installed packages, which the tests of this file run without on GitHub.
  const { checkInstances } = await import('../../design/tools/instances.mjs');
  try {
    const root = repository(process.cwd()).git('rev-parse', '--show-toplevel');
    const repo = repository(root);
    repo.requireExactly(repo.git('rev-parse', 'HEAD'));
    const stale = () => checkInstances(root).stale;
    if (!stale().length) say('The boards are up to date.');
    else {
      const refresh = designRefresh({ repo, hub: github(root), say, stillStale: stale });
      const committed = await refresh.finish(await refresh.start());
      say(committed ? 'Committed the refreshed boards.' : RESUME);
      if (!committed) process.exitCode = 75;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
