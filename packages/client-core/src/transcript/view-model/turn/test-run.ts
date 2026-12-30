/** What a test command's own output says about its tests, exit code or not. Pure. */
import { isTruncatedResult, resolveResultText } from '../../tools/shared/result';
import { testCommand, type TestRun } from './test-command';
import { readTally, type Tally } from './test-summary';
import { toolKind } from './tool-kind';
import { argText, exitCode, runsInBackground, statesFailure } from './tool-values';
import type { ToolPart } from './types';

export interface TestOutcome {
  readonly state: 'failed' | 'passed';
  readonly runs: readonly TestRun[];
  /** "2 of 128 failed", "128 passed"; none for a pass that printed no total. */
  readonly label?: string;
}

const known = new WeakMap<ToolPart, { outcome: TestOutcome | undefined }>();

function label({ failed, passed, what }: Tally): string {
  if (!failed) return `${passed} passed`;
  const total = passed === undefined ? '' : ` of ${failed + passed}`;
  if (!what) return `${failed}${total} failed`;
  const files = failed === 1 && !total ? 'test file' : 'test files';
  return `${failed}${total} ${files} failed`;
}

function read(part: ToolPart): TestOutcome | undefined {
  if (toolKind(part.toolName) !== 'shell' || part.result === undefined || runsInBackground(part)) return undefined;
  const exitedWell = !statesFailure(part);
  const command = testCommand(argText(part, 'command') || argText(part, 'input'));
  if (!command) return undefined;
  const { runs, masked, filtered } = command;
  const { text } = resolveResultText(part.result);
  const tally = isTruncatedResult(part.result)
    ? undefined
    : readTally(text, { filtered, runners: runs.map((run) => run.runner) });
  // An exit code nothing could hide is surer than any text the tests printed.
  const sure = exitedWell && !masked;
  if (tally?.failed) return sure ? undefined : { state: 'failed', runs, label: label(tally) };
  if (!exitedWell || exitCode(part, false)) return undefined;
  if (tally) return { state: 'passed', runs, label: label(tally) };
  return sure ? { state: 'passed', runs } : undefined;
}

/** How the tests of a finished command went; undefined whenever its output leaves a doubt. */
export function testOutcome(part: ToolPart): TestOutcome | undefined {
  const cached = known.get(part);
  if (cached) return cached.outcome;
  const outcome = read(part);
  known.set(part, { outcome });
  return outcome;
}
