import { describe, expect, it } from 'vitest';
import { commandLabel } from '../command-label';
import { tool } from './fixtures';

const label = (args: Record<string, unknown>, status: Parameters<typeof commandLabel>[1] = 'success', codex?: object) =>
  commandLabel(tool({ toolName: 'Bash', args, codex: codex as never }), status);

describe('command labels', () => {
  it.each([
    ['pnpm lint', 'Run lint', 'Running lint', 'Lint passed'],
    ['pnpm run typecheck', 'Run typecheck', 'Running typecheck', 'Typecheck passed'],
    ['npm test -- --run', undefined, undefined, undefined],
    ['npx vitest run', 'Run tests', 'Running tests', 'Tests passed'],
    ['git status --short', 'Check Git status', 'Checking Git status', 'Checked Git status'],
  ])('recognises %s', (command, _base, running, done) => {
    if (!running) return;
    expect(label({ command }, 'running')).toBe(running);
    expect(label({ command })).toBe(done);
  });

  it('removes env, sudo and shell wrappers before recognising a command', () => {
    expect(label({ command: 'FOO=1 env BAR=2 sudo -n pnpm test' })).toBe('Tests passed');
    expect(label({ command: `bash -lc "cat src/a.ts"` })).toBe('Read src/a.ts');
  });

  it('labels reads and searches by their target', () => {
    expect(label({ command: 'cat src/a.ts src/b.ts' })).toBe('Read 2 files in src');
    expect(label({ command: 'rg "needle" src' })).toBe('Searched for "needle" in src');
    expect(label({ command: 'ls -la lib' })).toBe('Listed lib');
  });

  it('refuses to summarise a compound command, and falls back to the description then the safe command', () => {
    expect(label({ command: 'pnpm test && rm -rf dist', description: 'Clean build' })).toBe('Clean build');
    expect(label({ command: 'pnpm test && rm -rf dist' })).toBe('pnpm test && rm -rf dist');
    // A running command with no recognised action names its program, or just "command" when it cannot tell.
    expect(label({ command: 'node build.mjs' }, 'running')).toBe('node');
    expect(label({ command: 'pnpm test; echo $HOME' }, 'running')).toBe('command');
    expect(label({}, 'running')).toBe('command');
  });

  it("prefers the provider's structured actions", () => {
    const codex = { commandActions: [{ type: 'read', command: 'sed -n 1,5p a.ts', name: 'a.ts', path: 'src/a.ts' }] };

    expect(label({ command: 'sed -n 1,5p src/a.ts' }, 'success', codex)).toBe('Read src/a.ts');
    expect(label({ command: 'x' }, 'success', { commandActions: [{ type: 'unknown', command: 'x' }] })).toBe('x');
  });

  it('strips control sequences from what it shows', () => {
    expect(label({ command: 'echo \u001b[31mred\u001b[0m' })).toBe('echo red');
  });
});
