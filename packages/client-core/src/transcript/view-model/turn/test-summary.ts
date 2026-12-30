/** The totals test runners print at the end of a run. Only formats that can't be mistaken for prose. Pure. */

export interface Tally {
  readonly failed: number;
  /** Undefined when the output doesn't say how many passed. */
  readonly passed?: number;
  readonly what?: 'test files';
}

export interface Reading {
  /** The end of the output may be all that is left of it. */
  readonly filtered: boolean;
  /** Several runs were asked for: their totals add up. */
  readonly many: boolean;
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
/** `pnpm -r` and task runners put the package in front of each line. */
const PREFIX = String.raw`(?:[\w@./#-]+(?: [\w:.-]+)?: +)?`;

const amount = (counts: string, word: string) => Number(new RegExp(`(\\d+) ${word}\\b`).exec(counts)?.[1] ?? 0);
const add = (all: readonly Tally[]): Tally | undefined =>
  all.length
    ? all.reduce((sum, next) => ({
        failed: sum.failed + next.failed,
        ...(sum.passed !== undefined && next.passed !== undefined && { passed: sum.passed + next.passed }),
        ...(sum.what && next.what && { what: sum.what }),
      }))
    : undefined;

const VITEST = {
  tests: String.raw`Tests {2}((?:\d+ [a-z ]+? ?\| )*\d+ [a-z ]+) \(\d+\)`,
  files: String.raw`Test Files {2}((?:\d+ [a-z ]+? ?\| )*\d+ [a-z ]+) \(\d+\)`,
};
const JEST = { tests: String.raw`Tests: +(.+), \d+ total`, files: String.raw`Test Suites: +(.+), \d+ total` };

function javascript(text: string, { filtered, many }: Reading, format: typeof VITEST): Tally | undefined {
  const find = (body: string) => [...text.matchAll(new RegExp(`^ *(${PREFIX}) *${body} *$`, 'gm'))];
  const read = (body: string, what?: 'test files') => {
    const found = find(body);
    const several = many || found.some((match) => match[1]);
    const used = several ? found : found.slice(-1);
    const all = add(
      used.map((match) => ({ failed: amount(match[2]!, 'failed'), passed: amount(match[2]!, 'passed') })),
    );
    if (!all) return undefined;
    return { ...(several && filtered ? { failed: all.failed } : all), ...(what && { what }) };
  };
  const tests = read(format.tests);
  if (tests?.failed) return tests;
  const files = read(format.files, 'test files');
  if (files?.failed) return files;
  // Vitest fails a run for an error outside its tests, whatever its totals say.
  return new RegExp(`^ *${PREFIX} *Errors {2}\\d+ error`, 'm').test(text) ? undefined : tests;
}

function pytest(text: string, { many }: Reading): Tally | undefined {
  const line = /^(?:=+ )?((?:\d+ [a-z]+, )*\d+ [a-z]+) in [\d.]+s(?: \([\d:]+\))?(?: =+)?$/gm;
  const found = [...text.matchAll(line)].map((match) => match[1]!);
  return add(
    (many ? found : found.slice(-1)).map((counts) => ({
      failed: amount(counts, 'failed') + amount(counts, 'errors?'),
      passed: amount(counts, 'passed'),
    })),
  );
}

/** Cargo prints one total for each test binary and stops at the first that fails. */
function cargo(text: string, { filtered }: Reading): Tally | undefined {
  const found = [...text.matchAll(/^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;/gm)];
  const all = add(found.map((match) => ({ passed: Number(match[1]), failed: Number(match[2]) })));
  if (!all) return undefined;
  if (all.failed) return filtered ? { failed: all.failed } : all;
  return filtered || /^error(?:\[|:)/m.test(text) ? undefined : all;
}

function go(text: string, { filtered }: Reading): Tally | undefined {
  const failed = text.match(/^--- FAIL: /gm)?.length ?? 0;
  const passed = text.match(/^--- PASS: /gm)?.length ?? 0;
  if (failed) return passed && !filtered ? { failed, passed } : { failed };
  return passed && !filtered && !/^FAIL\b/m.test(text) ? { failed, passed } : undefined;
}

/** Both of Swift's frameworks count failed checks in their totals, so the failed tests are counted by name. */
function swift(text: string, { filtered }: Reading): Tally | undefined {
  const names = (pattern: RegExp) => new Set([...text.matchAll(pattern)].map((match) => match[1])).size;
  const old =
    /^Test Suite '(?:All|Selected) tests' (?:passed|failed) at .*\n\s*Executed (\d+) tests?, with (\d+) failures?/m.exec(
      text,
    );
  const modern = /^\S+ +Test run with (\d+) tests?\b.* (passed|failed) after /m.exec(text);
  const parts: Tally[] = [];
  if (Number(old?.[1])) {
    const failed = Number(old![2]) && names(/^Test Case '(.+)' failed \(/gm);
    if (Number(old![2]) && !failed) return undefined;
    parts.push({ failed, passed: Number(old![1]) - failed });
  }
  if (Number(modern?.[1])) {
    const failed = modern![2] === 'failed' ? names(/^\S+ +Test (?!run )(.+) failed after /gm) : 0;
    if (modern![2] === 'failed' && !failed) return undefined;
    parts.push({ failed, passed: Number(modern![1]) - failed });
  }
  const all = add(parts);
  return all && filtered ? (all.failed ? { failed: all.failed } : undefined) : all;
}

export function readTally(output: string, reading: Reading): Tally | undefined {
  const text = output.replace(ANSI, '').replace(/\r/g, '');
  const found = [
    javascript(text, reading, VITEST),
    javascript(text, reading, JEST),
    pytest(text, reading),
    cargo(text, reading),
    go(text, reading),
    swift(text, reading),
  ].filter((tally) => tally !== undefined);
  // A total of nothing says nothing.
  return add(found.filter((tally) => tally.failed || tally.passed));
}
