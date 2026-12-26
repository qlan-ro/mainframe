/** A step the run has not reached: what it is and, in a few words, what it does. */
import { scopeAt, stepLabel } from '../domain/tokens';
import { BlockSummary } from '../editor/BlockSummary';
import { StepSummary } from '../editor/StepSummary';
import type { PlannedStep } from './run-plan';
import { RunRow } from './RunRow';
import type { RunRowContext } from './RunStepRow';
import { isBlock } from './run-timeline';

interface Props {
  planned: PlannedStep;
  context: RunRowContext;
  /** The pass or branch this step belongs to. */
  place?: string;
}

function Summary({ planned: { step }, context: { catalog, definition } }: Props) {
  if (!definition) return null;
  const tokens = scopeAt(definition, catalog, step.id);
  if (isBlock(step)) return <BlockSummary step={step} tokens={tokens} catalog={catalog} oneLine />;
  // An action and a question already say what they are in their name.
  if (step.kind === 'run_action' || step.kind === 'ask_me') return null;
  return <StepSummary step={step} tokens={tokens} catalog={catalog} hideEmpty />;
}

export function PlannedRow(props: Props) {
  const { ref, step, state } = props.planned;
  return (
    <RunRow
      status={state}
      label={(props.place ? `${props.place} · ` : '') + stepLabel(step, props.context.catalog)}
      preview={<Summary {...props} />}
      testId={`automations-run-upcoming-${ref}`}
    />
  );
}
