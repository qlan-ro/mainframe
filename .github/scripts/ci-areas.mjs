import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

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

export function changedPaths(base, head) {
  if (![base, head].every((sha) => /^[0-9a-f]{40}$/.test(sha))) {
    throw new Error('Expected base and head commit SHAs');
  }
  const parents = git('show', '-s', '--format=%P', 'HEAD').toString().trim();
  if (parents !== `${base} ${head}`) {
    throw new Error('Checkout does not match the PR merge commit parents');
  }
  const diff = git('diff', '--name-only', '-z', '--no-renames', base, 'HEAD', '--');
  return diff.toString().split('\0').slice(0, -1);
}

if (import.meta.main) {
  const paths = changedPaths(process.env.BASE_SHA, process.env.HEAD_SHA);
  const selected = selectAreas(paths);
  appendFileSync(process.env.GITHUB_OUTPUT, `areas=${JSON.stringify(selected)}\n`);
}
