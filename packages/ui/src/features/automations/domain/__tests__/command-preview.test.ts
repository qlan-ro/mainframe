import { expect, it } from 'vitest';
import type { ChipText } from '../../contract';
import { FEATURE_SPIKE_FIXTURE } from '../../fixtures/fixtures';
import { buildCommandPreview } from '../command-preview';

function fixtureScript(): ChipText {
  const gate = FEATURE_SPIKE_FIXTURE.definition.steps[1];
  const step = gate?.kind === 'if' ? gate.then.find((s) => s.kind === 'run_action') : undefined;
  if (step?.kind !== 'run_action' || !step.params.script) throw new Error('the fixture lost its run_command script');
  return step.params.script;
}

const ref = { stepId: 'a', output: 'b' };
const chip = { token: ref };
const scope = { stepId: 'pick-feature', output: 'scope' };

it.each<[string, ChipText, string, Record<string, unknown>, unknown[]]>([
  [
    'the double-quoted chip of the reference fixture',
    fixtureScript(),
    'echo "Verifying feature scope: "$MF_1"" && pnpm --filter @qlan-ro/mainframe-core build',
    { MF_1: scope },
    [],
  ],
  ['a repeated token', [chip, ' and ', chip], '"$MF_1" and "$MF_2"', { MF_1: ref, MF_2: ref }, []],
  ['an unquoted heredoc', ['cat <<EOF\n', chip, '\nEOF\n'], 'cat <<EOF\n"$MF_1"\nEOF\n', { MF_1: ref }, []],
  [
    'single quotes, where nothing expands',
    ["echo '", chip, "'"],
    `echo '"$MF_1"'`,
    { MF_1: ref },
    [{ index: 1, message: expect.stringContaining('single quotes') }],
  ],
  [
    'a quoted heredoc, where nothing expands',
    ["cat <<'EOF'\nHello ", chip, '\nEOF\n'],
    `cat <<'EOF'\nHello "$MF_1"\nEOF\n`,
    { MF_1: ref },
    [{ index: 1, message: expect.stringContaining('heredoc') }],
  ],
])('previews %s', (_name, script, text, envMap, warnings) => {
  expect(buildCommandPreview(script)).toEqual({ text, envMap, warnings });
});
