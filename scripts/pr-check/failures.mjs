// Names of failed tests in the output of vitest, cargo test, cargo-nextest and node --test.
const PATTERNS = [
  { kind: 'vitest', line: /^\s*FAIL\s+(?:\|?[\w-]+\|?\s+)?(\S+\.test\.[cm]?[jt]sx?(?: > .+?)?)\s*$/ },
  { kind: 'vitest, outside a test', line: /^This error originated in "(\S+)" test file/ },
  { kind: 'nextest', line: /^\s*(?:TRY \d+ )?(?:FAIL|TIMEOUT|SIGABRT|SIGSEGV) \[[^\]]+\](?: \([^)]*\))? (.+?)\s*$/ },
  { kind: 'cargo', line: /^test (\S+)(?: - should panic)? \.\.\. FAILED$/ },
  { kind: 'node', line: /^\s*✖ (?!failing tests)(.+?) \([\d.]+ms\)$/ },
];

const plain = (text) => text.replace(/\u001b\[[\d;]*m/g, '').replace(/^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, '');

export function failedTests(output) {
  const names = plain(output)
    .split('\n')
    .flatMap((line) => PATTERNS.flatMap(({ line: pattern }) => pattern.exec(line)?.[1] ?? []));
  return [...new Set(names)];
}
