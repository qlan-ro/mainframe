import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const reports = [
  /^AGENTS\.md$/,
  /^\.changeset\/[^/]+\.md$/,
  /^docs\/(audit|benchmarks)\//,
  /^\.agents\/skills\/changelog-watch\/(reports\/[^/]+\.md|state\.json)$/,
];

export function needsFullRun(paths) {
  return !paths.length || paths.some((path) => !reports.some((pattern) => pattern.test(path)));
}

function selectFullRun(before) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  try {
    if (git('rev-parse', 'HEAD^1').trim() !== before) return true;
    const paths = git('diff', '--name-only', '-z', '--no-renames', 'HEAD^1', 'HEAD', '--');
    return needsFullRun(paths.split('\0').slice(0, -1));
  } catch {
    console.warn('Could not compare the push with its parent. Running every suite.');
    return true;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  appendFileSync(process.env.GITHUB_OUTPUT, `full=${selectFullRun(process.env.BEFORE)}\n`);
}
