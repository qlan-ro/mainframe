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
    'Check Git status, read Git log and read build.log',
  ],
  [
    'checks, the current commit and logs reached through a variable',
    'git status -sb | head -5; git rev-parse HEAD; R=/tmp/example; tail -4 "$R/report.log" | cut -c1-90; ' +
      'test ! -f "$R/tests.log" || tail -5 "$R/tests.log" | cut -c1-129; date',
    'Check Git status, identify the current commit and read 2 logs',
  ],
  ['every step after a wrapped one', `bash -lc 'git status' && pnpm test`, 'Check Git status and run tests'],
  ['a wrapper inside a step', `cd a && sh -c "cargo fmt"`, 'Format Rust code'],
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
  ['a workspace-root script', 'pnpm -w test', 'Run tests'],
  ['a script in an npm workspace', 'npm -w packages/ui run build', 'Build'],
  ['env and timeout before a script', 'CI=1 timeout 60 npm test', 'Run tests'],
  ['a search with its folder', 'rg -n -g "*.ts" "toolRowFacts" packages/ui/src', 'Search for "toolRowFacts" in src'],
  ['a file listing', 'rg --files src', 'List files in src'],
  ['a search for a computed pattern', 'grep -rn "$NAME" src', 'Search in src'],
  ['a printed file range', "sed -n '1,80p' src/app.ts", 'Read app.ts'],
  ['two files', 'head -n 20 a.ts b.ts', 'Read 2 files'],
  ['a file through a variable', 'cat "$FILE"', 'Read a file'],
  ['a followed log', 'tail -f server.log', 'Follow server.log'],
  ['a listing', 'ls -la crates', 'List crates'],
  ['git with global options', 'git -C repo --no-pager log --oneline -5', 'Read Git log'],
  ['git rev-parse without HEAD by its subcommand', 'git rev-parse --show-toplevel', 'Run git rev-parse'],
  ['a git subcommand without its message', 'git commit -m "Fix the row; keep the fades"', 'Run git commit'],
  ['a CLI with nested subcommands', 'gh pr checks 1317 --watch', 'Run gh pr checks'],
  ['a Python module', 'python3 -m pytest tests/test_rows.py -q', 'Run tests'],
  ['a check before a step by the step', 'test -f a.txt && install -m 755 a bin/', 'Run install'],
  ['a script by its file', 'python3 scripts/release.py --dry-run', 'Run release.py'],
  ['inline Python', `python3 -c "import json; print(json.load(open('a.json'))['x'])"`, 'Run a Python script'],
  ['inline Node.js', `node -e "console.log(require('./package.json').version)"`, 'Run a Node.js script'],
  ['Python with an option value', 'python3 -W ignore', 'Run a Python script'],
  ['inline code through a launcher', 'npx tsx -e "console.log(42)"', 'Run a Node.js script'],
  ['a launcher with its own options', 'npx -y tsx scripts/gen.ts', 'Run gen.ts'],
  ['inline Python in combined options', 'python3 -uc "import sys; print(sys.version)"', 'Run a Python script'],
  ['a script behind an interpreter option', 'python3 -u scripts/release.py', 'Run a Python script'],
  ['a script name that is no clear file', 'node server', 'Run a Node.js script'],
  ['a shell script with its own -c', 'bash ./build.sh -c "git status"', 'Run build.sh'],
  ['a shell script after --', 'bash -e -- ./build.sh -c "git status"', 'Run build.sh'],
  ['a shell with an option it may read a value for', 'bash -o pipefail -c "git status"', 'Run a shell script'],
  ['a script the pipe feeds', 'printf hello | python3 scripts/process.py', 'Run process.py'],
  ['a pipe into a filter by its source', 'git status | head', 'Check Git status'],
  ['a program by its file', './tools/deploy.sh staging', 'Run deploy.sh'],
  ['only setup steps', 'cd examples', 'Run cd'],
  [
    'many steps',
    'git status; git log; git diff; ls; rg foo',
    'Check Git status, read Git log, show Git diff and 2 more',
  ],
  ['a loop', 'for f in *.ts; do wc -l "$f"; done', 'Run a shell script'],
  ['a heredoc', "cat <<'EOF' > a.txt\nhi\nEOF", 'Run a shell script'],
  ['an unbalanced quote', "echo 'oops", 'Run a shell script'],
  ['a subshell', '(cd a && make)', 'Run a shell script'],
])('names %s', (_what, command, expected) => {
  expect(sentence(command)).toBe(expected);
});

it.each([
  ['a long prefix chain', `${'env '.repeat(400)}ls src`, 'List src'],
  ['launchers launching launchers', `${'npx '.repeat(400)}vitest`, 'Run npx'],
  ['Python modules running modules', `${'python3 -m '.repeat(200)}pytest`, 'Run python3'],
  ['shells nested in shells', `bash -c "sh -c 'zsh -c \\"bash -c git\\"'"`, 'Run a shell script'],
  ['a command too long to read', `git status; ${'ls a; '.repeat(2000)}`, 'Run a shell script'],
  ['more steps than it reads', 'ls a; '.repeat(40), 'Run a shell script'],
])('falls back to a plain name for %s', (_what, command, expected) => {
  expect(sentence(command)).toBe(expected);
});

it('names nothing for an empty command', () => {
  expect(commandWords('  ')).toBeUndefined();
});

it('keeps control characters out of the words', () => {
  expect(sentence('cat "a\u001b[31mb.ts"')).toBe('Read ab.ts');
});
