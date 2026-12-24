/**
 * What a definition still leaves empty. The daemon checks the same rules in
 * `mainframe-automations/src/domain/missing_parts.rs`; the shared cases are in
 * `packages/types/fixtures/automations/missing-parts.json`.
 *
 * An empty part blocks a new automation and an added or changed step. A step
 * that was saved with the same part empty and is otherwise untouched only
 * warns, so an old automation stays editable.
 */
import type {
  ActionCatalogEntry,
  ActionField,
  AskAgentStep,
  AskMeStep,
  AutomationDefinition,
  AutomationExpectedOutput,
  AutomationStep,
  AutomationTrigger,
  ChipText,
  ConditionRow,
  RunActionStep,
} from '../automation.js';
import { isTokenPart } from './chip-parts.js';
import { comparatorNeedsValue } from './comparators.js';
import { savedParts } from './saved-steps.js';
import { childBodies } from './step-bodies.js';
import type { ValidationIssue } from './validate.js';

const VALUE_MISSING = 'Fill in what to compare with.';
const NO_STEPS = 'Add a step inside this block.';

const blank = (text: string): boolean => text.trim() === '';
const blankText = (parts: ChipText | undefined): boolean =>
  (parts ?? []).every((part) => !isTokenPart(part) && blank(part));

export function missingParts(
  definition: AutomationDefinition,
  catalog: ActionCatalogEntry[],
  saved?: AutomationDefinition,
): ValidationIssue[] {
  const kept = saved && savedParts(definition, saved, catalog);
  const issues: ValidationIssue[] = [];

  for (const trigger of definition.triggers) {
    const msg = triggerGap(trigger);
    if (msg)
      issues.push({
        stepId: null,
        triggerId: trigger.id,
        level: kept?.hasTrigger(trigger) ? 'warning' : 'error',
        msg,
      });
  }

  const walk = (steps: AutomationStep[]) => {
    for (const step of steps) {
      const gaps = stepGaps(step, catalog);
      const before = gaps.length > 0 ? kept?.sameStep(step) : undefined;
      const known = before ? stepGaps(before, catalog) : [];
      for (const msg of gaps) issues.push({ stepId: step.id, level: known.includes(msg) ? 'warning' : 'error', msg });
      childBodies(step).forEach(walk);
    }
  };
  walk(definition.steps);
  return issues;
}

function triggerGap(trigger: AutomationTrigger): string | null {
  if (trigger.kind !== 'schedule') return null;
  const { schedule } = trigger;
  switch (schedule.type) {
    case 'once':
      return blank(schedule.at) ? 'Pick a date and time for the one-off run.' : null;
    case 'every_n_hours':
      return schedule.n ? null : 'Pick how often this runs.';
    case 'weekly':
      if (schedule.days.length === 0) return 'Pick a day for the schedule.';
      break;
    case 'daily':
    case 'weekdays':
      break;
  }
  return blank(schedule.at) ? 'Pick a time for the schedule.' : null;
}

function stepGaps(step: AutomationStep, catalog: ActionCatalogEntry[]): string[] {
  const when = (missing: boolean, msg: string): string[] => (missing ? [msg] : []);
  switch (step.kind) {
    case 'ask_agent':
      return agentGaps(step);
    case 'ask_me':
      return formGaps(step);
    case 'run_action':
      return neededFields(step, catalog)
        .filter((field) => blankText(step.params[field.key]))
        .map((field) => `Fill in "${field.label}".`);
    case 'notify':
      return when(blankText(step.message), 'Write the message to send.');
    case 'set_variable':
      return when(blankText(step.value), 'Fill in the value.');
    case 'if':
      return [
        ...when(step.conditions.length === 0, 'Add a condition.'),
        ...when(step.conditions.some(conditionValueMissing), VALUE_MISSING),
        ...when(step.then.length === 0 && step.otherwise.length === 0, 'Add a step under Then or Otherwise.'),
      ];
    case 'loop':
      return [
        ...when(step.conditions.some(conditionValueMissing), VALUE_MISSING),
        ...when(step.steps.length === 0, NO_STEPS),
      ];
    case 'repeat':
    case 'retry':
      return when(step.steps.length === 0, NO_STEPS);
    case 'parallel':
      return when(
        step.branches.some((branch) => branch.length === 0),
        'Add a step to every branch.',
      );
    case 'wait':
    case 'break':
      return [];
  }
}

function agentGaps(step: AskAgentStep): string[] {
  const gaps: string[] = [];
  if (blankText(step.prompt)) gaps.push('Write what the agent should do.');
  if (step.worktree && blankText(step.worktree.branchName)) gaps.push('Name the branch for the worktree.');
  return gaps.concat((step.expects ?? []).flatMap((output) => expectedOutputGap(output) ?? []));
}

export function expectedOutputGap({ key, type, options }: AutomationExpectedOutput): string | null {
  if (blank(key)) return 'An expected result needs a name.';
  return type === 'choice' && !options?.length ? `"${key}" is a choice with no options.` : null;
}

function formGaps(step: AskMeStep): string[] {
  const gaps: string[] = [];
  if (blank(step.title)) gaps.push('Give the form a title.');
  if (step.fields.length === 0) gaps.push('Add a field to the form.');
  for (const field of step.fields) {
    // A field without a label shows its key. A label cleared in the editor is unfinished.
    if (field.label !== undefined && blank(field.label) && field.key) gaps.push('A form field needs a label.');
    if (field.showWhen && blank(field.showWhen.equals)) {
      gaps.push(`Fill in when to show "${field.label && !blank(field.label) ? field.label : field.key}".`);
    }
  }
  return gaps;
}

/** Whether `row` compares with something the person has not filled in. */
export function conditionValueMissing(row: ConditionRow): boolean {
  if (!comparatorNeedsValue(row.comparator)) return false;
  if (Array.isArray(row.value)) return row.value.length === 0;
  return row.value === undefined || (typeof row.value === 'string' && blank(row.value));
}

/** The keys an action's params schema requires. */
export function requiredParams(action: ActionCatalogEntry): string[] {
  const required = (action.paramsSchema as { required?: unknown } | null | undefined)?.required;
  return Array.isArray(required) ? required.filter((key) => typeof key === 'string') : [];
}

/** A field shown for one choice only is never `required` in the schema, but the action cannot run that choice without it. */
function neededFields(step: RunActionStep, catalog: ActionCatalogEntry[]): ActionField[] {
  const action = catalog.find((entry) => entry.id === step.actionId);
  if (!action) return [];
  const required = requiredParams(action);
  return (action.fields ?? []).filter(({ key, showWhen }) =>
    showWhen ? step.params[showWhen.key]?.[0] === showWhen.equals : required.includes(key),
  );
}
