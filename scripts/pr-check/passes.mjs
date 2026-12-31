import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { codeAreas, hash, isRefreshed } from './repo.mjs';

const KEPT = 400;

/** What passed, for every worktree of this clone. Only the newest entries stay. */
export function passes(repo) {
  const file = join(repo.commonDir(), 'pr-check.json');
  const read = () => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return [];
    }
  };
  return {
    get: (key) => read().find((entry) => entry.key === key),
    find: (match) => read().filter(match),
    add(entry) {
      const entries = [...read().filter(({ key }) => key !== entry.key), entry].slice(-KEPT);
      writeFileSync(`${file}.${process.pid}`, `[\n${entries.map((e) => JSON.stringify(e)).join(',\n')}\n]\n`);
      renameSync(`${file}.${process.pid}`, file);
    },
  };
}

/** A check passes again without running while the files of its areas and its part of the change stay the same. */
export function checkKeys(repo, commit, changed) {
  const files = repo.files(commit).map(([path, blob]) => ({ line: `${path} ${blob}`, areas: codeAreas([path]) }));
  const checker = repo.git('ls-tree', commit, 'scripts/pr-check', '.github/ci-areas.json');
  return ({ id, areas }) => {
    const concerns = (selected) => !areas || areas.some((area) => selected.includes(area));
    return hash(
      id,
      checker,
      files
        .filter((file) => concerns(file.areas))
        .map(({ line }) => line)
        .join('\n'),
      changed
        .filter(({ path }) => !isRefreshed(path) && concerns(codeAreas([path])))
        .map(({ status, path }) => status + path)
        .join('\n'),
    );
  };
}

const whole = (tree, base) => hash('all', tree, base);

export function rememberCommit(repo, store, commit, baseRef) {
  const tree = repo.treeOf(commit);
  const base = repo.treeOf(repo.mergeBase(baseRef, commit));
  store.add({ key: whole(tree, base), tree, base: baseRef });
}

/** A commit passed when its tree did, against the tree it still branches from. */
export function commitPassed(repo, store, commit) {
  const tree = repo.treeOf(commit);
  return store
    .find((entry) => entry.tree === tree)
    .some((entry) => {
      try {
        return entry.key === whole(tree, repo.treeOf(repo.mergeBase(entry.base, commit)));
      } catch {
        return false;
      }
    });
}
