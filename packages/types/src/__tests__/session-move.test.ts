import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  MAX_MOVE_BYTES,
  MAX_MOVE_LEAVE_OUT,
  MAX_MOVE_NEXT_STEP_CHARS,
  MAX_MOVE_REASON_CHARS,
  MoveFetchSchema,
  MoveRequestSchema,
  NextStepOutcomeSchema,
  ProjectCloneSchema,
  parseMoveProposeResult,
} from '../session-move.js';

const fixture = JSON.parse(
  readFileSync(
    new URL('../../../core-rs/crates/mainframe-types/tests/fixtures/moves/session-move.json', import.meta.url),
    'utf8',
  ),
) as { limits: unknown } & Record<'requests' | 'fetches' | 'clones' | 'nextSteps', unknown[]>;

it('reads the requests and limits the daemon writes', () => {
  expect(fixture.requests.map((request) => MoveRequestSchema.parse(request))).toEqual(fixture.requests);
  expect(fixture.fetches.map((fetch) => MoveFetchSchema.parse(fetch))).toEqual(fixture.fetches);
  expect(fixture.clones.map((clone) => ProjectCloneSchema.parse(clone))).toEqual(fixture.clones);
  expect(fixture.nextSteps.map((step) => NextStepOutcomeSchema.parse(step))).toEqual(fixture.nextSteps);
  expect(fixture.limits).toEqual({
    bytes: MAX_MOVE_BYTES,
    reasonChars: MAX_MOVE_REASON_CHARS,
    nextStepChars: MAX_MOVE_NEXT_STEP_CHARS,
    leaveOut: MAX_MOVE_LEAVE_OUT,
  });
});

it('reads a proposal from the tool result and nothing from a refusal', () => {
  const result = { requestId: 'req_1', status: 'pending', note: 'Waiting for the user.' };
  expect(parseMoveProposeResult(JSON.stringify(result))).toEqual(result);
  expect(parseMoveProposeResult('Bot conversations stay on their worker.')).toBeNull();
});
