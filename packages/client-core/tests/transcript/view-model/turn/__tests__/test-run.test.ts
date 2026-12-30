import { expect, it } from 'vitest';
import { resolveToolStatus } from '../../../../../src/transcript/view-model/turn/tool-status';
import { toolRowFacts } from '../../../../../src/transcript/view-model/turn/tool-row';
import { build, only } from './build-turns-fixture';
import { assistant, bash, user } from './fixtures';

const VITEST_FAILED =
  ' Test Files  1 failed | 18 passed (19)\n      Tests  2 failed | 126 passed (128)\n   Start at  10:12:28';
const VITEST_PASSED = ' Test Files  19 passed (19)\n      Tests  128 passed (128)';
const CARGO = (passed: number, failed: number) =>
  `test result: ${failed ? 'FAILED' : 'ok'}. ${passed} passed; ${failed} failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s`;
const row = (command: string, result: string, overrides: object = {}) => {
  const part = bash(command, { result, ...overrides });
  const status = resolveToolStatus(part, new Set());
  return [status, toolRowFacts(part, status).receipt];
};
const errored = { isError: true };

it.each([
  ['vitest behind a filter', 'pnpm test 2>&1 | tail -5', VITEST_FAILED, 'failed', '2 of 128 failed'],
  [
    'vitest in colour',
    'npx vitest run; true',
    '\u001b[2m      Tests \u001b[22m \u001b[31m2 failed\u001b[39m | 126 passed (128)',
    'failed',
    '2 of 128 failed',
  ],
  [
    'a vitest file that did not load',
    'pnpm test | tail -5',
    ' Test Files  1 failed | 18 passed (19)\n      Tests  126 passed (126)',
    'failed',
    '1 of 19 test files failed',
  ],
  ['vitest passed', 'cd web && pnpm test', VITEST_PASSED, 'success', '128 passed'],
  [
    'jest',
    'npx jest | tail',
    'Test Suites: 1 failed, 3 passed, 4 total\nTests:       2 failed, 1 skipped, 125 passed, 128 total',
    'failed',
    '2 of 127 failed',
  ],
  [
    'pytest',
    'python -m pytest | tail -1',
    '==== 2 failed, 126 passed, 3 warnings in 1.20s ====',
    'failed',
    '2 of 128 failed',
  ],
  ['two pytest runs', 'pytest a; pytest b', '3 passed in 1.0s\n4 passed in 1.0s', 'success', '7 passed'],
  ['two runners', 'cargo test; pytest', `${CARGO(3, 0)}\n4 passed in 1.0s`, 'success', '7 passed'],
  ['quiet pytest', 'uv run pytest -q', '128 passed in 1.20s', 'success', '128 passed'],
  ['every cargo binary', 'cargo test', `${CARGO(100, 0)}\n${CARGO(28, 0)}`, 'success', '128 passed'],
  ['cargo with only the end left', 'cargo test 2>&1 | tail -3', CARGO(26, 2), 'failed', '2 failed'],
  [
    'go',
    'go test ./... ; true',
    '--- FAIL: TestA (0.00s)\n    --- FAIL: TestA/sub (0.00s)\nFAIL\tx/y\t0.1s',
    'failed',
    '1 failed',
  ],
  [
    'swift',
    'swift test | cat',
    "Test Case '-[A.B testC]' failed (0.1 seconds).\nTest Suite 'All tests' failed at 2026-01-01 10:00:00.000.\n\t Executed 128 tests, with 3 failures (0 unexpected) in 1.2 (1.3) seconds",
    'failed',
    '1 failed',
  ],
  [
    'every package',
    'pnpm -r test; true',
    `a test:       Tests  1 failed | 9 passed (10)\nb test:       Tests  5 passed (5)`,
    'failed',
    '1 of 15 failed',
  ],
  ['Codex in a shell', "/bin/zsh -lc 'pnpm test | tail -5'", VITEST_FAILED, 'failed', '2 of 128 failed'],
])('reads the tests of a command that says “exit 0”: %s', (_name, command, output, status, receipt) => {
  expect(row(command, output)).toEqual([status, receipt]);
});

it.each([
  ['a command that only shows a log', 'tail -5 test.log', VITEST_FAILED],
  ['an exit code nothing could hide', 'pnpm test', VITEST_FAILED],
  ['a run with an alternative', 'pnpm test | tail -5 || echo no', VITEST_FAILED],
  ['a loop', 'for i in 1 2; do pnpm test | tail -5; done', VITEST_PASSED],
  ['part of what cargo printed', 'cargo test | tail -3', CARGO(28, 0)],
  ['vitest without its line of files', 'pnpm test | tail -4', '      Tests  126 passed (126)\n   Start at  10:12:28'],
  ['jest without its line of files', 'npx jest | tail -4', 'Tests:       126 passed, 126 total\nTime:        1 s'],
  ['a pytest run that printed no total', 'pytest a; pytest b | tail -1', '3 passed in 1.0s'],
  ['a script that printed no total', 'pnpm test:a; pnpm test:b', VITEST_PASSED],
  ['another runner that printed no total', 'cargo test; pytest', `${CARGO(3, 0)}\n${CARGO(4, 0)}`],
  ['prose about tests', 'pnpm test | tail -5', '2 tests failed yesterday, 126 passed'],
  ['an error outside the tests', 'pnpm test | tail -5', `${VITEST_PASSED}\n     Errors  1 error`],
])('claims nothing about %s', (_name, command, output) => {
  expect(row(command, output)).toEqual(['success', 'exit 0']);
});

it('names the failed tests of a command that failed, and its exit code where no test did', () => {
  expect(row('pnpm test', `Exit code 1\n${VITEST_FAILED}`, errored)).toEqual(['failed', '2 of 128 failed']);
  expect(row('pnpm test', `Exit code 1\n${VITEST_PASSED}`, errored)).toEqual(['failed', 'exit 1']);
  expect(row('pnpm test; echo "exit $?"', `${VITEST_PASSED}\nexit 1`)).toEqual(['success', 'exit 1']);
});

it.each([
  ['the same command', 'pnpm test a.test.ts | tail', 'pnpm test a.test.ts', true],
  ['all tests', 'pnpm test a.test.ts | tail', 'pnpm test', true],
  [
    'the same file by another launcher',
    'npx vitest run src/a.test.ts | tail',
    'pnpm exec vitest run src/a.test.ts --silent',
    true,
  ],
  ['the folder of the file', 'pytest tests/a.py::test_x | tail', 'pytest tests', true],
  ['one file of all', 'pnpm test | tail', 'pnpm test a.test.ts', false],
  ['another file', 'pnpm test a.test.ts | tail', 'pnpm test b.test.ts', false],
  ['another package', 'cd web && pnpm test | tail', 'cd api && pnpm test', false],
  ['another script', 'pnpm test:e2e | tail', 'pnpm test', false],
  ['the same test with its output shown', 'cargo test foo | tail', 'cargo test foo -- --nocapture', true],
  ['the same test on one thread', 'cargo test foo | tail', 'cargo test foo -- --test-threads=1', true],
  ['the same test on one thread, spaced', 'cargo test foo | tail', 'cargo test foo -- --test-threads 1', true],
  ['the whole workspace', 'cargo test | tail', 'cargo test --workspace', true],
  ['the whole workspace of a package', 'cargo test -p foo | tail', 'cargo test --workspace', true],
  ['one test in the whole workspace', 'cargo test -p foo a | tail', 'cargo test --workspace b', false],
  ['the workspace without the package', 'cargo test | tail', 'cargo test --workspace --exclude foo', false],
  ['the package among others', 'cargo test -p foo | tail', 'cargo test -p bar --package=foo', true],
  ['one of the packages', 'cargo test -p foo -p bar | tail', 'cargo test -p foo', false],
  ['one package of the workspace', 'cargo test --workspace | tail', 'cargo test -p foo', false],
  ['every package', 'pnpm test | tail', 'pnpm -r test', true],
  ['every package of a filter', 'pnpm --filter ui test | tail', 'pnpm --recursive test', true],
  ['all packages but one', 'pnpm -r test | tail', "pnpm -r --filter '!ui' test", false],
  ['all tests with coverage', 'pnpm test a.test.ts | tail', 'pnpm test --coverage', true],
])('lets %s passing make failed tests good or not', (_name, before, after, good) => {
  const [bad, well] = before.startsWith('pytest')
    ? ['2 failed, 1 passed in 1.0s', '3 passed in 1.0s']
    : before.startsWith('cargo')
      ? [CARGO(1, 2), CARGO(3, 0)]
      : [VITEST_FAILED, VITEST_PASSED];
  const failed = bash(before, { result: bad });
  const steps = [failed, bash(after, { result: well }), bash('ls')];
  const turn = only(build([user('u'), assistant('a', steps)]));
  expect(turn.failed).toEqual(good ? [] : [failed.toolCallId]);
  expect(turn.retried).toEqual(good ? [failed.toolCallId] : []);
});
