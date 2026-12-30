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
  /** The runner of each run that was asked for. The totals of several runs add up. */
  readonly runners: readonly string[];
}

/** What one format finds: the tally, and how many totals it adds up. */
interface Found {
  readonly tally: Tally;
  readonly totals: number;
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

function javascript(text: string, { filtered, runners }: Reading, format: typeof VITEST): Found | undefined {
  const find = (body: string) => [...text.matchAll(new RegExp(`^ *(${PREFIX}) *${body} *$`, 'gm'))];
  const read = (body: string, what?: 'test files') => {
    const found = find(body);
    const several = runners.length > 1 || found.some((match) => match[1]);
    const used = several ? found : found.slice(-1);
    const all = add(
      used.map((match) => ({ failed: amount(match[2]!, 'failed'), passed: amount(match[2]!, 'passed') })),
    );
    if (!all) return undefined;
    const tally = { ...(several && filtered ? { failed: all.failed } : all), ...(what && { what }) };
    return { tally, totals: used.length };
  };
  const tests = read(format.tests);
  if (tests?.tally.failed) return tests;
  const files = read(format.files, 'test files');
  if (files?.tally.failed) return files;
  // A file that did not load shows only in the line of files, which a filter can drop.
  if (filtered && !files) return undefined;
  // Vitest fails a run for an error outside its tests, whatever its totals say.
  return new RegExp(`^ *${PREFIX} *Errors {2}\\d+ error`, 'm').test(text) ? undefined : tests;
}

function pytest(text: string, { runners }: Reading): Found | undefined {
  const line = /^(?:=+ )?((?:\d+ [a-z]+, )*\d+ [a-z]+) in [\d.]+s(?: \([\d:]+\))?(?: =+)?$/gm;
  const found = [...text.matchAll(line)].map((match) => match[1]!);
  const used = runners.length > 1 ? found : found.slice(-1);
  const tally = add(
    used.map((counts) => ({
      failed: amount(counts, 'failed') + amount(counts, 'errors?'),
      passed: amount(counts, 'passed'),
    })),
  );
  return tally && { tally, totals: used.length };
}

/** Cargo prints one total for each test binary and stops at the first that fails. */
function cargo(text: string, { filtered }: Reading): Found | undefined {
  const found = [...text.matchAll(/^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;/gm)];
  const all = add(found.map((match) => ({ passed: Number(match[1]), failed: Number(match[2]) })));
  if (!all) return undefined;
  const totals = found.length;
  if (all.failed) return { tally: filtered ? { failed: all.failed } : all, totals };
  return filtered || /^error(?:\[|:)/m.test(text) ? undefined : { tally: all, totals };
}

function go(text: string, { filtered }: Reading): Found | undefined {
  const failed = text.match(/^--- FAIL: /gm)?.length ?? 0;
  const passed = text.match(/^--- PASS: /gm)?.length ?? 0;
  const totals = failed + passed;
  if (failed) return { tally: passed && !filtered ? { failed, passed } : { failed }, totals };
  return passed && !filtered && !/^FAIL\b/m.test(text) ? { tally: { failed, passed }, totals } : undefined;
}

/** Both of Swift's frameworks count failed checks in their totals, so the failed tests are counted by name. */
function swift(text: string, { filtered }: Reading): Found | undefined {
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
  if (!all || (filtered && !all.failed)) return undefined;
  return { tally: filtered ? { failed: all.failed } : all, totals: 1 };
}

const NATIVE = ['pytest', 'cargo', 'go', 'swift'];
/** How many of the runs can have printed this format. A script can start any runner, so there is always one. */
const asked = (runners: readonly string[], format: string) =>
  Math.max(1, runners.filter((name) => (NATIVE.includes(name) ? name : 'script') === format).length);

export function readTally(output: string, reading: Reading): Tally | undefined {
  const text = output.replace(ANSI, '').replace(/\r/g, '');
  const formats: readonly [string, Found | undefined][] = [
    ['script', javascript(text, reading, VITEST)],
    ['script', javascript(text, reading, JEST)],
    ['pytest', pytest(text, reading)],
    ['cargo', cargo(text, reading)],
    ['go', go(text, reading)],
    ['swift', swift(text, reading)],
  ];
  // A total of nothing says nothing.
  const found = formats.flatMap(([format, one]) =>
    one && (one.tally.failed || one.tally.passed)
      ? [{ tally: one.tally, runs: Math.min(one.totals, asked(reading.runners, format)) }]
      : [],
  );
  const all = add(found.map(({ tally }) => tally));
  const runs = found.reduce((sum, one) => sum + one.runs, 0);
  // A run that printed no total may have crashed.
  return all?.failed || runs >= reading.runners.length ? all : undefined;
}
