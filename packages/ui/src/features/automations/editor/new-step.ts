/** A step as it starts out: valid defaults for every kind, so nothing in it is ever half defined. */
import type { ActionCatalogEntry, AutomationStep, LoopBlock, RepeatBlock } from '../contract';
import type { TokenDescriptor } from '../domain/tokens';
import { startingParams } from '../steps/action-fields';

/** What a row of the Add step list stands for. */
export type StepChoice =
  { kind: Exclude<AutomationStep['kind'], 'run_action'> } | { kind: 'run_action'; actionId: string };

// The built-in tokens, today and now, are always in scope, so a list or a first token is always found.
function firstList(tokens: TokenDescriptor[]): RepeatBlock['items'] {
  const token = tokens.find((t) => t.type === 'list') ?? tokens[0];
  return token?.ref ?? { stepId: 'builtin', output: 'today' };
}

const newRepeat = (id: string, tokens: TokenDescriptor[]): RepeatBlock => ({
  id,
  kind: 'repeat',
  items: firstList(tokens),
  steps: [],
});

// 20 passes cover a build polled every 30 seconds, and a runaway condition still ends within minutes.
const newLoop = (id: string): LoopBlock => ({
  id,
  kind: 'loop',
  mode: 'until',
  match: 'all',
  conditions: [],
  maxIterations: 20,
  steps: [],
});

export function newStep(choice: StepChoice, tokens: TokenDescriptor[], catalog: ActionCatalogEntry[]): AutomationStep {
  const id = crypto.randomUUID();
  switch (choice.kind) {
    case 'ask_agent':
      return { id, kind: 'ask_agent', prompt: [] };
    case 'ask_me':
      return {
        id,
        kind: 'ask_me',
        title: 'Ask me',
        fields: [{ key: 'answer', label: 'Answer', type: 'text', required: false }],
      };
    case 'run_action':
      return { id, kind: 'run_action', actionId: choice.actionId, params: startingParams(catalog, choice.actionId) };
    case 'notify':
      return { id, kind: 'notify', message: [] };
    case 'set_variable':
      return { id, kind: 'set_variable', name: '', value: [''] };
    case 'wait':
      return { id, kind: 'wait', seconds: 300 };
    case 'if':
      return { id, kind: 'if', match: 'all', conditions: [], then: [], otherwise: [] };
    case 'repeat':
      return newRepeat(id, tokens);
    case 'loop':
      return newLoop(id);
    case 'break':
      return { id, kind: 'break' };
    case 'retry':
      return { id, kind: 'retry', maxAttempts: 3, steps: [] };
    // Fewer than two branches run nothing side by side.
    case 'parallel':
      return { id, kind: 'parallel', branches: [[], []] };
  }
}

export type RepeatKind = 'each' | LoopBlock['mode'];
export type RepeatingStep = RepeatBlock | LoopBlock;

export const repeatKindOf = (step: RepeatingStep): RepeatKind => (step.kind === 'repeat' ? 'each' : step.mode);

/** The same block repeating another way. Its steps stay, and `before` brings back what it last said that way. */
export function repeatAs(
  kind: RepeatKind,
  step: RepeatingStep,
  tokens: TokenDescriptor[],
  before?: RepeatingStep,
): RepeatingStep {
  const { id, steps } = step;
  if (kind === 'each') return { ...(before?.kind === 'repeat' ? before : newRepeat(id, tokens)), steps };
  if (step.kind === 'loop') return { ...step, mode: kind };
  return { ...(before?.kind === 'loop' ? before : newLoop(id)), mode: kind, steps };
}
