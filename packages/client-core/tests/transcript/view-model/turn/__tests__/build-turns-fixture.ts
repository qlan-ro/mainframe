/** What the turn-model tests share: a build over the fixture scope, and readers of what it placed. */
import { expect } from 'vitest';
import type { TranscriptMessage } from '../../../../../src/transcript/view-model/transcript-message';
import { buildTurns } from '../../../../../src/transcript/view-model/turn/build-turns';
import type { TurnCache } from '../../../../../src/transcript/view-model/turn/turn-cache';
import type { TurnModel, TurnScope, TurnUnit } from '../../../../../src/transcript/view-model/turn/types';
import { scope, stamp } from './fixtures';

export const build = (messages: TranscriptMessage[], options: Partial<TurnScope> = {}, cache?: TurnCache) =>
  buildTurns(messages, scope(options), cache);
export const only = (model: TurnModel) => {
  expect(model.turns.size).toBe(1);
  return [...model.turns.values()][0]!;
};
const label = ({ part }: TurnUnit) =>
  part.type === 'tool-call' ? part.toolName : part.type === 'text' ? part.text : part.type;
export const roles = (model: TurnModel, id: string) => {
  const slice = model.slices.get(id)!;
  return { work: slice.work.map(label), markers: slice.markers.map(label), answer: slice.answer.map(label) };
};
export const work = (turn: string, more = {}) => stamp(turn, 'work', more);
export const answer = (turn: string, more = {}) => stamp(turn, 'answer', more);
