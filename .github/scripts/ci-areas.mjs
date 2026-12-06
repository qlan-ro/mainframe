import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

import { pathToFileURL } from 'node:url';

const { all, sharedJs, ...areas } = JSON.parse(readFileSync(new URL('../ci-areas.json', import.meta.url)));
const jsAreas = ['static', 'ui', 'mobile', 'e2e'];
const matches = (patterns, path) => patterns.some((pattern) => new RegExp(pattern).test(path));

export function selectAreas(paths) {
  return Object.keys(areas).filter((area) =>
    paths.some((path) => matches(all, path) ||
      (jsAreas.includes(area) && matches(sharedJs, path)) ||
      matches(areas[area], path)),
  );
}

function git(...args) {
  return execFileSync('git', args, { maxBuffer: 32 * 1024 * 1024 });
}

export function changedPaths(head) {
  if (!/^[0-9a-f]{40}$/.test(head)) {
    throw new Error('Expected the PR head commit SHA');
  }
  const parents = git('show', '-s', '--format=%P', 'HEAD').toString().trim().split(' ');
  if (parents.length !== 2 || parents[1] !== head) {
    throw new Error('Checkout does not match the PR merge commit parents');
  }
  const diff = git('diff', '--name-only', '-z', '--no-renames', parents[0], 'HEAD', '--');
  return diff.toString().split('\0').slice(0, -1);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is required');
  const paths = changedPaths(process.env.HEAD_SHA);
  const selected = selectAreas(paths);
  appendFileSync(process.env.GITHUB_OUTPUT, `areas=${JSON.stringify(selected)}\n`);
}
