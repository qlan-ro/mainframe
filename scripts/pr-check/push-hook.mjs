#!/usr/bin/env node
// .husky/pre-push: refuses a commit that `pnpm pr:check` has not passed, unless main already holds it.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { commitPassed, passes } from './passes.mjs';
import { repository } from './repo.mjs';

const EXEMPT = /^refs\/heads\/(main$|release\/|changeset-release\/|design-refresh\/)/;

/** The pushed branches that still need a pass. `lines` is what git writes to the hook. */
export function unchecked(lines, passed) {
  return lines
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' '))
    .filter(([, sha, remote]) => !/^0+$/.test(sha) && remote.startsWith('refs/heads/') && !EXEMPT.test(remote))
    .filter(([, sha]) => !passed(sha))
    .map(([, sha, remote]) => ({ sha, branch: remote.slice('refs/heads/'.length) }));
}

function onMain(repo, sha) {
  try {
    repo.git('merge-base', '--is-ancestor', sha, 'origin/main');
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = repository(process.cwd());
  const store = passes(repo);
  const refused = unchecked(readFileSync(0, 'utf8'), (sha) => onMain(repo, sha) || commitPassed(repo, store, sha));
  for (const { sha, branch } of refused) {
    const here = sha === repo.git('rev-parse', 'HEAD');
    process.stderr.write(
      `Not pushed: ${branch} (${sha.slice(0, 9)}) has no passing check. ` +
        `Run${here ? '' : ' in its worktree'}: pnpm pr:check\n`,
    );
  }
  process.exitCode = refused.length ? 1 : 0;
}
