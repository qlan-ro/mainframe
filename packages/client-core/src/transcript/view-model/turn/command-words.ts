/**
 * A command line named by its steps ("Check Git status and run tests") for a row too narrow for the line. Known
 * programs are named by what they do, others by their program; anything unusual is "a shell script". Pure.
 */
import { shellSteps } from './shell-steps';
import { displayText } from './values';

interface Phrase {
  readonly verb: string;
  readonly target?: string;
  /** What a read step reads: all reads of a line are named together. */
  readonly files?: readonly string[];
}

const MAX_PHRASES = 3;
const MAX_LENGTH = 4000;
const MAX_STEPS = 24;
const MAX_DEPTH = 3;

const SCRIPT: Phrase = { verb: 'Run', target: 'a shell script' };
const TESTS: Phrase = { verb: 'Run', target: 'tests' };
const TYPECHECK: Phrase = { verb: 'Typecheck' };
const LINT: Phrase = { verb: 'Lint' };
const BUILD: Phrase = { verb: 'Build' };

const wordSet = (list: string) => new Set(list.split(' '));
const KEYWORDS = wordSet('for while until if case select function do then');
/** Steps that set the stage or check something for the others. */
const SETUP = wordSet('cd pushd popd set export source . true : echo printf sleep test [ date pwd');
const PREFIXES = wordSet('env nice time timeout command exec nohup sudo !');
/** Pipe consumers that only trim what the step before printed. */
const FILTERS = wordSet('head tail cut sort uniq wc tr grep rg sed awk jq tee');
const SUBCOMMANDS = wordSet('git gh cargo go make just docker kubectl brew uv');
const LANGUAGES = new Map([
  ['python', 'Python'],
  ['python3', 'Python'],
  ['node', 'Node.js'],
  ['tsx', 'Node.js'],
]);

const isFlag = (word: string) => word.startsWith('-');
const operands = (args: readonly string[]) => args.filter((arg) => !isFlag(arg));
const baseName = (path: string) => path.replace(/\/+$/, '').replace(/^.*\//, '');
/** A path's last part, unless it is computed when the line runs. */
const named = (path: string | undefined) => {
  const name = path && baseName(path);
  return name && !/[$`]/.test(name) ? name : undefined;
};

function withoutPrefixes(words: readonly string[]): readonly string[] {
  let i = 0;
  for (let word = words[0]; word !== undefined; word = words[i]) {
    if (/^[A-Za-z_]\w*=/.test(word)) i++;
    else if (!PREFIXES.has(word)) break;
    else {
      i++;
      while (words[i]?.startsWith('-')) i += words[i] === '-n' || words[i] === '-u' ? 2 : 1;
      if (word === 'timeout' && /^\d/.test(words[i] ?? '')) i++;
    }
  }
  return i ? words.slice(i) : words;
}

const fileNames = (paths: readonly string[]) =>
  paths.length > 1
    ? `${paths.length} ${paths.every((path) => path.endsWith('.log')) ? 'logs' : 'files'}`
    : (named(paths[0]) ?? 'a file');

function readPhrase(program: string, args: readonly string[]): Phrase | undefined {
  const paths = operands(args).filter((arg) => !/^[+-]?\d+$/.test(arg));
  if (program === 'sed') {
    if (!args.includes('-n') || args.some((arg) => arg.startsWith('-i'))) return undefined;
    paths.shift();
  }
  if (!paths.length) return undefined;
  if (program === 'tail' && args.some((arg) => /^-[a-zA-Z]*[fF]/.test(arg)))
    return { verb: 'Follow', target: fileNames(paths) };
  return { verb: 'Read', files: paths };
}

const VALUE_FLAGS = new Set(['-g', '-t', '-T', '-A', '-B', '-C', '-m', '-f', '--glob', '--type', '--max-count']);

function searchPhrase(args: readonly string[]): Phrase {
  const free: string[] = [];
  let pattern: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '-e' || arg === '--regexp') pattern ??= args[++i];
    else if (VALUE_FLAGS.has(arg)) i++;
    else if (!isFlag(arg)) free.push(arg);
  }
  const dir = named(free[0]);
  if (args.includes('--files')) return { verb: 'List', target: dir ? `files in ${dir}` : 'files' };
  pattern ??= free.shift();
  const what = pattern && !/[$`]/.test(pattern) && pattern.length <= 40 ? `for "${pattern}"` : '';
  const where = free.length === 1 && named(free[0]) ? `in ${named(free[0])}` : '';
  return { verb: 'Search', target: [what, where].filter(Boolean).join(' ') || 'files' };
}

const GIT = new Map<string, Phrase>([
  ['status', { verb: 'Check', target: 'Git status' }],
  ['log', { verb: 'Read', target: 'Git log' }],
  ['diff', { verb: 'Show', target: 'Git diff' }],
  ['show', { verb: 'Show', target: 'a Git revision' }],
  ['blame', { verb: 'Read', target: 'Git blame' }],
]);

function gitPhrase(args: readonly string[]): Phrase {
  let i = 0;
  while (args[i]?.startsWith('-')) i += args[i] === '-C' || args[i] === '-c' ? 2 : 1;
  const rest = args.slice(i);
  if (rest[0] === 'rev-parse' && rest.includes('HEAD')) return { verb: 'Identify', target: 'the current commit' };
  return GIT.get(rest[0] ?? '') ?? generic('git', rest);
}

function scriptName(name: string): Phrase | undefined {
  if (/^(?:install|i|ci|add)$/.test(name)) return { verb: 'Install', target: 'dependencies' };
  if (/^(?:test|vitest|jest|pytest|mocha)\b/.test(name)) return TESTS;
  if (/^(?:typecheck|type-check|tsc)\b/.test(name)) return TYPECHECK;
  if (/^(?:lint|eslint)\b/.test(name)) return LINT;
  return /^build\b/.test(name) ? BUILD : undefined;
}

const PM_VALUE_FLAGS = new Set(['--filter', '-F', '-C', '--dir', '--prefix', '--workspace']);

function packagePhrase(program: string, args: readonly string[]): Phrase {
  let i = 0;
  while (args[i]?.startsWith('-')) i += PM_VALUE_FLAGS.has(args[i]!) || (program === 'npm' && args[i] === '-w') ? 2 : 1;
  if (args[i] === 'workspace') i += 2;
  if (['run', 'exec', 'dlx', 'x'].includes(args[i] ?? '')) i++;
  const name = args[i] ?? '';
  return scriptName(name) ?? { verb: 'Run', target: /^[a-z][\w:.-]*$/.test(name) ? `${program} ${name}` : program };
}

const CARGO = new Map<string, Phrase>([
  ['test', TESTS],
  ['nextest', TESTS],
  ['build', BUILD],
  ['check', { verb: 'Check', target: 'Rust code' }],
  ['clippy', LINT],
  ['fmt', { verb: 'Format', target: 'Rust code' }],
]);

function generic(program: string, args: readonly string[]): Phrase {
  if (!/^[\w@+.:-]+$/.test(program)) return { verb: 'Run', target: 'a command' };
  const subs = SUBCOMMANDS.has(program) ? operands(args) : [];
  const words = subs.slice(0, program === 'gh' ? 2 : 1).filter((sub) => /^[a-z][\w:.-]*$/.test(sub));
  return { verb: 'Run', target: [program, ...words].join(' ') };
}

/** `python3 a.py` by its file; inline code, stdin and anything after an option by their language. */
function interpreted(program: string, args: readonly string[], depth: number): Phrase | Phrase[] {
  const language = LANGUAGES.get(program)!;
  const [first, ...rest] = args;
  if (language === 'Python' && first === '-m') return stepPhrases(rest, depth + 1);
  const file = first && /^[\w@+./][\w@+./-]*\.[a-z]\w*$/i.test(first) ? named(first) : undefined;
  return { verb: 'Run', target: file ?? `a ${language} script` };
}

/** `bash -lc 'script'` by its script and `bash a.sh` by its file; an option it may read a value for stops it. */
function shell(args: readonly string[], depth: number): Phrase | Phrase[] {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--' || !/^[-+]/.test(arg))
      return { verb: 'Run', target: named(arg === '--' ? args[i + 1] : arg) ?? 'a shell script' };
    if (!/^-[a-np-zA-NP-Z]+$/.test(arg)) return SCRIPT;
    if (!arg.includes('c')) continue;
    const inner = scriptPhrases(args[i + 1] ?? '', depth + 1);
    return inner?.length ? inner : SCRIPT;
  }
  return SCRIPT;
}

function launched(args: readonly string[], depth: number): Phrase[] {
  let i = 0;
  while (isFlag(args[i] ?? '')) i += args[i] === '-p' || args[i] === '--package' ? 2 : 1;
  return stepPhrases(args.slice(i), depth + 1);
}

type Handler = (program: string, args: readonly string[], depth: number) => Phrase | Phrase[] | undefined;
const each = (programs: readonly string[], handler: Handler) => programs.map((program) => [program, handler] as const);

const HANDLERS = new Map<string, Handler>([
  ['git', (_, args) => gitPhrase(args)],
  ...each(['cat', 'nl', 'less', 'bat', 'head', 'tail', 'sed'], readPhrase),
  ...each(['ls', 'tree'], (_, args) => ({ verb: 'List', target: named(operands(args).pop()) ?? 'files' })),
  ...each(['rg', 'grep', 'ag'], (_, args) => searchPhrase(args)),
  ...each(['find', 'fd'], () => ({ verb: 'Find', target: 'files' })),
  ['cargo', (_, args) => CARGO.get(operands(args)[0] ?? '')],
  ['go', (_, args) => (args[0] === 'test' ? TESTS : undefined)],
  ...each(['pnpm', 'npm', 'yarn', 'bun'], packagePhrase),
  ...each(['npx', 'pnpx', 'bunx'], (_, args, depth) => launched(args, depth)),
  ...each([...LANGUAGES.keys()], interpreted),
  ...each(['bash', 'sh', 'zsh'], (_, args, depth) => shell(args, depth)),
  ...each(['vitest', 'jest', 'pytest', 'mocha'], () => TESTS),
  ['tsc', () => TYPECHECK],
  ['eslint', () => LINT],
]);

function stepPhrases(words: readonly string[], depth: number): Phrase[] {
  const program = baseName(words[0] ?? '');
  const args = words.slice(1);
  if (depth > MAX_DEPTH) return [generic(program, [])];
  const found = HANDLERS.get(program)?.(program, args, depth) ?? generic(program, args);
  return Array.isArray(found) ? found : [found];
}

function scriptPhrases(script: string, depth: number): Phrase[] | undefined {
  const steps = depth > MAX_DEPTH ? undefined : shellSteps(script);
  if (!steps || steps.length > MAX_STEPS) return undefined;
  if (steps.some((step) => KEYWORDS.has(step.words[0] ?? ''))) return undefined;
  const commands = steps
    .map((step) => ({ words: withoutPrefixes(step.words), piped: step.piped }))
    .filter(({ words, piped }) => words.length && !(piped && FILTERS.has(baseName(words[0]!))))
    .map(({ words }) => words);
  const work = commands.filter((words) => !SETUP.has(words[0]!));
  return (work.length ? work : commands.slice(0, 1)).flatMap((words) => stepPhrases(words, depth));
}

const text = ({ verb, target }: Phrase) => (target ? `${verb} ${target}` : verb);
const lower = (value: string) => value.charAt(0).toLowerCase() + value.slice(1);
const sentence = (items: readonly string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : (items[0] ?? '');

function distinct(found: readonly Phrase[]): string[] {
  const files = [...new Set(found.flatMap((phrase) => phrase.files ?? []))];
  const reads = { verb: 'Read', target: fileNames(files) };
  return [...new Set(found.map((phrase) => text(phrase.files ? reads : phrase)))];
}

/** The words of a command line, or undefined for an empty one. Never more than three phrases. */
export function commandWords(command: string): { verb: string; target: string } | undefined {
  if (!command.trim()) return undefined;
  const found = command.length <= MAX_LENGTH ? scriptPhrases(command, 0) : undefined;
  const all = found?.length ? distinct(found) : [text(SCRIPT)];
  const items = all.slice(0, MAX_PHRASES).map((item, i) => (i ? lower(item) : item));
  if (all.length > MAX_PHRASES) items.push(`${all.length - MAX_PHRASES} more`);
  const line = displayText(sentence(items));
  const verb = line.split(' ', 1)[0]!;
  return { verb, target: line.slice(verb.length).trim() };
}
