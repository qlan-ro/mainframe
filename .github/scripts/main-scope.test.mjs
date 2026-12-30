import assert from 'node:assert/strict';
import test from 'node:test';
import { needsFullRun } from './main-scope.mjs';

for (const [name, paths, full] of [
  ['benchmark record', ['AGENTS.md', 'docs/benchmarks/run/REPORT.md', '.changeset/report.md'], false],
  ['audit record', ['docs/audit/2026-12/README.md'], false],
  [
    'adapter reports',
    ['.agents/skills/changelog-watch/reports/new.md', '.agents/skills/changelog-watch/state.json'],
    false,
  ],
  ['mixed push', ['docs/benchmarks/README.md', 'packages/ui/src/App.tsx'], true],
  ['CI configuration', ['.github/workflows/main.yml'], true],
  ['changed helper', ['.agents/skills/changelog-watch/scripts/check-surface.mjs'], true],
  ['an input to the daemon gate', ['docs/ARCHITECTURE.md'], true],
  ['unrecognized path', ['future/package.js'], true],
  ['empty diff', [], true],
]) {
  test(name, () => assert.equal(needsFullRun(paths), full));
}
