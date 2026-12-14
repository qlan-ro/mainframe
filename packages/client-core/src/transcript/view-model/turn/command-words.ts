/**
 * A command line in a few words ("Check git status and read the end of build.log") for a row too narrow for the line
 * itself. Only what the words of the command say: steps it does not know are named by their program. Pure.
 */
import { shellSteps, unwrapShell, type ShellStep } from './shell-steps';
import { displayText } from './values';

type Phrase = readonly [verb: string, target: string];

const MAX_PHRASES = 3;
const SCRIPT: Phrase = ['Run', 'a shell script'];
const TESTS: Phrase = ['Run', 'tests'];
const KEYWORDS = new Set(['for', 'while', 'until', 'if', 'case', 'select', 'function', 'do', 'then']);
/** Steps that only set the stage for the others. */
const SETUP = new Set(['cd', 'pushd', 'popd', 'set', 'export', 'source', '.', 'true', ':', 'echo', 'printf', 'sleep']);
const PREFIXES = new Set(['env', 'nice', 'time', 'timeout', 'command', 'exec', 'nohup', 'sudo']);
/** Tools whose first operand says what they do. */
const SUBCOMMANDS = new Set(['git', 'gh', 'cargo', 'go', 'make', 'just', 'docker', 'kubectl', 'brew', 'uv']);

const operands = (args: readonly string[]) => args.filter((arg) => !arg.startsWith('-'));
const fileName = (path: string) => path.replace(/\/+$/, '').replace(/^.*\//, '');

/** `FOO=1 nice -n 10 timeout 60 pnpm test` → `pnpm test`. */
function withoutPrefixes(words: readonly string[]): readonly string[] {
  let rest = words;
  for (;;) {
    const [first = '', ...more] = rest;
    if (/^[A-Za-z_]\w*=/.test(first)) rest = more;
    else if (PREFIXES.has(first)) {
      rest = more;
      while (rest[0]?.startsWith('-')) rest = rest.slice(rest[0] === '-n' || rest[0] === '-u' ? 2 : 1);
      if (first === 'timeout' && /^\d/.test(rest[0] ?? '')) rest = rest.slice(1);
    } else return rest;
  }
}

function files(paths: readonly string[], lead = ''): string | undefined {
  if (!paths.length) return undefined;
  if (paths.length > 2) return `${lead}${paths.length} files`;
  return lead + paths.join(' and ');
}

function readPhrase(program: string, args: readonly string[]): Phrase | undefined {
  const paths = operands(args).filter((arg) => !/^[+-]?\d+$/.test(arg));
  if (program === 'sed') {
    if (!args.includes('-n') || args.some((arg) => arg.startsWith('-i'))) return undefined;
    paths.shift();
  }
  if (program === 'tail' && args.some((arg) => /^-[a-zA-Z]*[fF]/.test(arg))) {
    const target = files(paths);
    return target ? ['Follow', target] : undefined;
  }
  const lead = program === 'head' ? 'the start of ' : program === 'tail' ? 'the end of ' : '';
  const target = files(paths, lead);
  return target ? ['Read', target] : undefined;
}

const VALUE_FLAGS = new Set(['-g', '-t', '-T', '-A', '-B', '-C', '-m', '-f', '--glob', '--type', '--max-count']);

function searchPhrase(args: readonly string[]): Phrase | undefined {
  const free: string[] = [];
  let pattern: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '-e' || arg === '--regexp') pattern ??= args[++i];
    else if (VALUE_FLAGS.has(arg)) i++;
    else if (!arg.startsWith('-')) free.push(arg);
  }
  pattern ??= free.shift();
  if (!pattern) return undefined;
  return ['Search', `for "${pattern}"${free.length === 1 ? ` in ${free[0]}` : ''}`];
}

const GIT = new Map<string, Phrase>([
  ['status', ['Check', 'git status']],
  ['log', ['Read', 'git log']],
  ['diff', ['Show', 'git diff']],
  ['show', ['Show', 'a git revision']],
  ['blame', ['Read', 'git blame']],
]);

function gitPhrase(args: readonly string[]): Phrase | undefined {
  let rest = args;
  while (rest[0]?.startsWith('-')) rest = rest.slice(rest[0] === '-C' || rest[0] === '-c' ? 2 : 1);
  return GIT.get(rest[0] ?? '') ?? generic('git', rest);
}

const TYPECHECK: Phrase = ['Typecheck', ''];
const LINT: Phrase = ['Lint', ''];
const BUILD: Phrase = ['Build', ''];

/** What a package script is for, by its name. */
function scriptName(name: string): Phrase | undefined {
  if (/^(?:install|i|ci|add)$/.test(name)) return ['Install', 'dependencies'];
  if (/^(?:test|vitest|jest|pytest|mocha)\b/.test(name)) return TESTS;
  if (/^(?:typecheck|type-check|tsc)\b/.test(name)) return TYPECHECK;
  if (/^(?:lint|eslint)\b/.test(name)) return LINT;
  return /^build\b/.test(name) ? BUILD : undefined;
}

const PM_VALUE_FLAGS = new Set(['--filter', '-F', '-C', '--dir', '--prefix', '-w', '--workspace']);

function packagePhrase(program: string, args: readonly string[]): Phrase | undefined {
  let rest = args;
  while (rest[0]?.startsWith('-')) rest = rest.slice(PM_VALUE_FLAGS.has(rest[0]) ? 2 : 1);
  if (['run', 'exec', 'dlx', 'x'].includes(rest[0] ?? '')) rest = rest.slice(1);
  const name = rest[0];
  if (!name) return undefined;
  return scriptName(name) ?? ['Run', `${program} ${name}`];
}

const CARGO = new Map<string, Phrase>([
  ['test', TESTS],
  ['nextest', TESTS],
  ['build', BUILD],
  ['check', ['Check', 'Rust code']],
  ['clippy', LINT],
  ['fmt', ['Format', 'Rust code']],
]);

function generic(program: string, args: readonly string[]): Phrase {
  if (!SUBCOMMANDS.has(program)) return ['Run', program];
  const subs = operands(args).slice(0, program === 'gh' ? 2 : 1);
  return ['Run', [program, ...subs.filter((sub) => /^[a-z][\w:-]*$/.test(sub))].join(' ')];
}

function script(program: string, args: readonly string[]): Phrase {
  const file = operands(args)[0];
  return ['Run', file ? fileName(file) : program];
}

type Handler = (program: string, args: readonly string[]) => Phrase | undefined;
const each = (programs: readonly string[], handler: Handler) => programs.map((program) => [program, handler] as const);

const HANDLERS = new Map<string, Handler>([
  ['git', (_, args) => gitPhrase(args)],
  ...each(['cat', 'nl', 'less', 'bat', 'head', 'tail', 'sed'], readPhrase),
  ...each(['ls', 'tree'], (_, args) => ['List', operands(args).pop() ?? 'files']),
  ...each(['rg', 'grep', 'ag'], (_, args) => searchPhrase(args)),
  ...each(['find', 'fd'], () => ['Find', 'files']),
  ['cargo', (_, args) => CARGO.get(operands(args)[0] ?? '')],
  ['go', (_, args) => (args[0] === 'test' ? TESTS : undefined)],
  ...each(['pnpm', 'npm', 'yarn', 'bun'], packagePhrase),
  ...each(['npx', 'pnpx', 'bunx'], (_, args) => phrase(operands(args))),
  ...each(['python', 'python3'], (program, args) => (args[0] === '-m' ? phrase(args.slice(1)) : script(program, args))),
  ...each(['node', 'tsx', 'bash', 'sh', 'zsh'], script),
  ...each(['vitest', 'jest', 'pytest', 'mocha'], () => TESTS),
  ['tsc', () => TYPECHECK],
  ['eslint', () => LINT],
]);

function phrase(words: readonly string[]): Phrase | undefined {
  const [first, ...args] = words;
  if (!first) return undefined;
  const program = fileName(first);
  return HANDLERS.get(program)?.(program, args) ?? generic(program, args);
}

const text = ([verb, target]: Phrase) => (target ? `${verb} ${target}` : verb);
const lower = (value: string) => value.charAt(0).toLowerCase() + value.slice(1);

function phrases(steps: readonly ShellStep[]): Phrase[] | undefined {
  const commands = steps.filter((step) => !step.piped).map((step) => withoutPrefixes(step.words));
  if (commands.some((words) => KEYWORDS.has(words[0] ?? ''))) return undefined;
  const work = commands.filter((words) => words[0] && !SETUP.has(words[0]));
  const named = (work.length ? work : commands.slice(0, 1)).map(phrase).filter((found) => found !== undefined);
  const seen = new Set<string>();
  return named.filter((found) => !seen.has(text(found)) && seen.add(text(found)));
}

const sentence = (items: readonly string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : (items[0] ?? '');

/** The words of a command line, or undefined for an empty one. Never more than three phrases. */
export function commandWords(command: string): { verb: string; target: string } | undefined {
  if (!command.trim()) return undefined;
  const steps = shellSteps(unwrapShell(command));
  const found = (steps && phrases(steps)) || [];
  const all = found.length ? found : [SCRIPT];
  const items = all.slice(0, MAX_PHRASES).map((each, i) => (i ? lower(text(each)) : text(each)));
  if (all.length > MAX_PHRASES) items.push(`${all.length - MAX_PHRASES} more`);
  const verb = all[0]![0];
  return { verb, target: displayText(sentence(items).slice(verb.length)) };
}
