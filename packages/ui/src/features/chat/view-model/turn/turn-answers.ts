import type { Draft } from './turn-drafts';
import { isQuestionTool } from './tool-kind';
import { answerUnits } from './turn-roles';
import type { TurnUnit } from './types';

function unitParts(draft: Draft): TurnUnit[][] {
  const starts = [...new Set([0, ...draft.partStarts])];
  return starts.map((start, index) => draft.units.slice(start, starts[index + 1]).flat());
}

export function answersOf(draft: Draft, running: boolean, pending: ReadonlySet<string>): ReadonlySet<TurnUnit> {
  const parts = unitParts(draft);
  const answers = new Set<TurnUnit>();
  const add = (units: readonly TurnUnit[], active: boolean) => {
    for (const unit of answerUnits(units, active)) answers.add(unit);
  };
  for (const [index, units] of parts.entries()) {
    let start = 0;
    for (const [position, { part }] of units.entries()) {
      if (
        part.type === 'tool-call' &&
        (isQuestionTool(part.toolName) || part.toolName === 'ExitPlanMode' || pending.has(part.toolCallId))
      ) {
        add(units.slice(start, position), true);
        start = position + 1;
      }
    }
    add(units.slice(start), running && index === parts.length - 1);
  }
  return answers;
}
