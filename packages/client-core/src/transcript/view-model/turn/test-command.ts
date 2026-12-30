/** Finds the test run in a command line and tells which tests it asks for. Pure. */
import { shellSteps, type ShellStep } from './shell-steps';

export interface TestCommand {
  readonly runs: readonly TestRun[];
  /** Something after the tests can hide their exit code. */
  readonly masked: boolean;
  /** Only a part of what the tests print is kept. */
  readonly filtered: boolean;
}

export interface TestRun {
  readonly runner: string;
  readonly folder?: string;
  /** The packages it names; none means all of them. */
  readonly packages: readonly string[];
  /** Other options that pick where or what, each with its value. */
  readonly options: readonly string[];
  /** Files, folders and names of tests; none means all of them. */
  readonly paths: readonly string[];
}

const wordSet = (list: string) => new Set(list.split(' '));
const PREFIXES = wordSet('env time do then sudo command exec nohup');
const BRANCHES = wordSet('for while until if case');
const LAUNCHERS = wordSet('npx bunx pnpx pnpm npm yarn bun node python python3 uv poetry exec run dlx x -m -- --run');
const NATIVE = wordSet('cargo go swift');
const SCRIPT = /^(?:test|vitest|jest|pytest)(?:[:.-][\w:.-]+)?$/;
/** How a run looks or how fast it goes, not what it tests. */
const LOOKS =
  /^(?:--|-[vqx]+|-s|-j\d*|-count=\d+|--(?:reporter|maxWorkers|silent|bail|verbose|quiet|nocapture|show-output|no-fail-fast|tb|color|no-color|runInBand|coverage|test-threads|jobs|durations)(?:=.*)?)$/;
const LOOKS_WITH_VALUE = wordSet('--reporter --maxWorkers --tb --color --test-threads --jobs -j');
const PLACES = wordSet('--manifest-path --package-path --config -c --root --prefix -C --dir --exclude');
const PACKAGES = wordSet('-p --package --filter -F -w --workspace');
/** Ask for every package, as naming none does. */
const EVERYTHING = new Map([
  ['cargo', wordSet('--workspace --all')],
  ['pnpm', wordSet('-r --recursive')],
]);

const baseName = (path: string) => path.replace(/^.*\//, '').replace(/\.m?js$/, '');

function unprefixed(words: readonly string[]): readonly string[] {
  let i = 0;
  while (/^[A-Za-z_]\w*=/.test(words[i] ?? '') || PREFIXES.has(words[i] ?? '')) i++;
  if (words[i] === 'timeout') i += 2;
  return words.slice(i);
}

function runnerOf(words: readonly string[]): { runner: string; rest: readonly string[] } | undefined {
  const program = baseName(words[0] ?? '');
  if (NATIVE.has(program)) {
    const at = words.indexOf('test');
    return at < 0 ? undefined : { runner: program, rest: words.filter((_, i) => i && i !== at) };
  }
  if (!LAUNCHERS.has(program) && !SCRIPT.test(program)) return undefined;
  const at = words.findIndex((word) => SCRIPT.test(baseName(word)));
  if (at < 0) return undefined;
  const name = baseName(words[at]!);
  return {
    // `pnpm test`, `npx vitest run` and `npx jest` are the same tests of a package.
    runner: /^(?:vitest|jest)$/.test(name) ? 'test' : name,
    rest: words.filter((word, i) => i !== at && !LAUNCHERS.has(word)),
  };
}

function testRun(words: readonly string[], folder?: string): TestRun | undefined {
  const found = runnerOf(words);
  if (!found) return undefined;
  const everything = EVERYTHING.get(baseName(words[0]!));
  const packages: string[] = [];
  const options: string[] = [];
  const paths: string[] = [];
  for (let i = 0; i < found.rest.length; i++) {
    const word = found.rest[i]!;
    const [, flag = word, inline] = /^(-[^=]+)=(.*)$/.exec(word) ?? [];
    if (everything?.has(word)) continue;
    if (LOOKS.test(word)) i += LOOKS_WITH_VALUE.has(word) ? 1 : 0;
    else if (PACKAGES.has(flag)) {
      const name = inline ?? found.rest[++i] ?? '';
      // pnpm's `!name` leaves a package out.
      if (name.startsWith('!')) options.push(name);
      else packages.push(name);
    } else if (PLACES.has(word)) options.push(`${word}=${found.rest[++i] ?? ''}`);
    else if (word.startsWith('-')) options.push(word);
    else paths.push(word.replace(/^\.\//, '').replace(/\/$/, ''));
  }
  return { runner: found.runner, packages, options, paths, ...(folder && { folder }) };
}

/** Codex wraps what it runs in a login shell. */
function unwrapped(steps: readonly ShellStep[], script: string): string {
  const [only] = steps;
  const wrapped = steps.length === 1 && /(?:^|\/)(?:ba|z)?sh$/.test(only!.words[0] ?? '');
  return wrapped && /^-l?c$/.test(only!.words[1] ?? '') ? (only!.words[2] ?? '') : script;
}

export function testCommand(line: string): TestCommand | undefined {
  if (!/test|jest/.test(line)) return undefined;
  const script = unwrapped(shellSteps(line) ?? [], line);
  const steps = shellSteps(script);
  // After `||` nothing tells which side's output this is.
  if (!steps || script.includes('||') || steps.some((step) => BRANCHES.has(step.words[0]!))) return undefined;
  const runs: TestRun[] = [];
  let folder: string | undefined;
  // What went to a file is shown by a later step, often only its end.
  let filtered = />\s*(?!&|\/dev\/null)\S/.test(script);
  let testing = false;
  for (const step of steps) {
    const words = unprefixed(step.words);
    if (step.piped) {
      filtered ||= testing;
      continue;
    }
    if (words[0] === 'cd') folder = words[1];
    const run = testRun(words, folder);
    testing = run !== undefined;
    if (run) runs.push(run);
  }
  return runs.length ? { runs, filtered, masked: /[|;\n]|(?<![&>])&(?![&>\d])/.test(script.trim()) } : undefined;
}

const covers = (all: string, one: string) => one === all || one.startsWith(`${all}/`) || one.startsWith(`${all}::`);

/** Whether everything `failed` ran is in what `passed` ran. */
function sameTests(passed: TestRun, failed: TestRun): boolean {
  if (passed.runner !== failed.runner) return false;
  if (passed.folder && failed.folder && passed.folder !== failed.folder) return false;
  if (!passed.options.every((option) => failed.options.includes(option))) return false;
  if (failed.options.some((option) => /^--(?:manifest|package)-path=/.test(option) && !passed.options.includes(option)))
    return false;
  const named = failed.packages.length > 0 && failed.packages.every((name) => passed.packages.includes(name));
  if (passed.packages.length && !named) return false;
  if (!passed.paths.length) return true;
  return failed.paths.length > 0 && failed.paths.every((path) => passed.paths.some((all) => covers(all, path)));
}

export const makesGood = (passed: readonly TestRun[], failed: readonly TestRun[]): boolean =>
  failed.every((run) => passed.some((other) => sameTests(other, run)));
