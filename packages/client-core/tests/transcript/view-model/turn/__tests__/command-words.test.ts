import { expect, it } from 'vitest';
import { commandWords } from '../../../../../src/transcript/view-model/turn/command-words';

const sentence = (command: string) => {
  const words = commandWords(command);
  return words && [words.verb, words.target].filter(Boolean).join(' ');
};

it.each([
  [
    'a Codex compound behind its shell wrapper',
    `/bin/zsh -lc 'cd examples && git status -sb | head -5; git log -1 --oneline; tail -4 build.log'`,
    'Check git status, read git log and read the end of build.log',
  ],
  [
    'a wrapped test run with its prefixes, filters and redirects',
    `/bin/zsh -lc 'nice -n 10 pnpm --filter @qlan-ro/mainframe-ui exec vitest run src/a.test.tsx 2>&1 | tail -40'`,
    'Run tests',
  ],
  [
    'a double-quoted wrapper',
    `bash -lc "cargo test -p mainframe-db && cargo clippy --all-targets"`,
    'Run tests and lint',
  ],
  ['scripts by name', 'pnpm typecheck && pnpm lint', 'Typecheck and lint'],
  ['env and timeout before a script', 'CI=1 timeout 60 npm test', 'Run tests'],
  [
    'a search with its folder',
    'rg -n -g "*.ts" "toolRowFacts" packages/ui/src',
    'Search for "toolRowFacts" in packages/ui/src',
  ],
  ['a printed file range', "sed -n '1,80p' src/app.ts", 'Read src/app.ts'],
  ['the start of two files', 'head -n 20 a.ts b.ts', 'Read the start of a.ts and b.ts'],
  ['a followed log', 'tail -f server.log', 'Follow server.log'],
  ['a listing', 'ls -la crates', 'List crates'],
  ['git with global options', 'git -C repo --no-pager log --oneline -5', 'Read git log'],
  ['a git subcommand without its message', 'git commit -m "Fix the row; keep the fades"', 'Run git commit'],
  ['a CLI with nested subcommands', 'gh pr checks 1317 --watch', 'Run gh pr checks'],
  ['a Python module', 'python3 -m pytest tests/test_rows.py -q', 'Run tests'],
  [
    'programs that share a script name by their own name',
    'test -f a.txt && install -m 755 a bin/',
    'Run test and run install',
  ],
  ['a script by its file', 'python3 scripts/release.py --dry-run', 'Run release.py'],
  ['a program by its file', './tools/deploy.sh staging', 'Run deploy.sh'],
  ['only setup steps', 'cd examples', 'Run cd'],
  [
    'many steps',
    'git status; git log; git diff; ls; rg foo',
    'Check git status, read git log, show git diff and 2 more',
  ],
  ['a loop', 'for f in *.ts; do wc -l "$f"; done', 'Run a shell script'],
  ['a heredoc', "cat <<'EOF' > a.txt\nhi\nEOF", 'Run a shell script'],
  ['an unbalanced quote', "echo 'oops", 'Run a shell script'],
  ['a subshell', '(cd a && make)', 'Run a shell script'],
])('names %s', (_what, command, expected) => {
  expect(sentence(command)).toBe(expected);
});

it('names nothing for an empty command', () => {
  expect(commandWords('  ')).toBeUndefined();
});

it('keeps control characters out of the words', () => {
  expect(sentence('cat "a\u001b[31mb.ts"')).toBe('Read ab.ts');
});
