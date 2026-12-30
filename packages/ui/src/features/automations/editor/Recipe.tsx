/** Recipe — a list of steps, each knowing what the ones before it produce, with drag to reorder. Blocks nest it. */
import { useState } from 'react';
import type { ActionCatalogEntry, AutomationStep } from '../contract';
import type { TokenDescriptor } from '../domain/tokens';
import { stepProduces } from '../domain/tokens';
import type { ValidationIssue } from '../domain/validate';
import { AddStepMenu } from './AddStepMenu';
import { BlockCard } from './BlockCard';
import { newStep, type StepChoice } from './new-step';
import { StepCard } from './StepCard';
import type { LeafStep } from './StepSummary';

function isBlock(
  step: AutomationStep,
): step is Extract<AutomationStep, { kind: 'if' | 'repeat' | 'loop' | 'retry' | 'parallel' }> {
  return (
    step.kind === 'if' ||
    step.kind === 'repeat' ||
    step.kind === 'loop' ||
    step.kind === 'retry' ||
    step.kind === 'parallel'
  );
}

export interface RecipeProps {
  steps: AutomationStep[];
  onChange: (next: AutomationStep[]) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  issues: ValidationIssue[];
  depth?: number;
  /** The block around this list cannot do without a step here. */
  needsStep?: boolean;
  /** A loop around this list that a step in it can stop. */
  inLoop?: boolean;
  /** The step that is open from the start and takes the focus. */
  startAt?: string;
  testId: string;
}

function useRecipe({ steps, onChange, tokens, catalog, inLoop = false, testId }: RecipeProps) {
  const [added, setAdded] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  function setAt(index: number, next: AutomationStep | null) {
    const arr = steps.slice();
    if (next === null) arr.splice(index, 1);
    else arr[index] = next;
    onChange(arr);
  }

  function move(from: number, to: number) {
    if (from === to) return;
    const arr = steps.slice();
    const [item] = arr.splice(from, 1);
    if (item === undefined) return;
    arr.splice(to, 0, item);
    onChange(arr);
  }

  const entries: Array<{ step: AutomationStep; before: TokenDescriptor[] }> = [];
  let running = tokens;
  for (const step of steps) {
    entries.push({ step, before: running });
    running = running.concat(stepProduces(step, catalog));
  }

  function addAt(i: number, before: TokenDescriptor[]) {
    return {
      catalog,
      inLoop,
      testId: i === steps.length ? testId + '-add' : testId + '-above-' + steps[i]!.id,
      onPick(choice: StepChoice) {
        const step = newStep(choice, before, catalog);
        setAdded(step.id);
        onChange([...steps.slice(0, i), step, ...steps.slice(i)]);
      },
    };
  }

  /** An action changed for another one stays the same step, so what reads its result still finds it. */
  function replaceAt(i: number, before: TokenDescriptor[], choice: StepChoice) {
    const next = newStep(choice, before, catalog);
    const step = choice.kind === 'run_action' ? { ...next, id: steps[i]!.id } : next;
    setAdded(step.id);
    setAt(i, step);
  }

  return { added, dragIndex, setDragIndex, entries, running, setAt, replaceAt, move, addAt };
}

function dragTarget(index: number, { dragIndex, setDragIndex, move }: ReturnType<typeof useRecipe>) {
  return {
    onDragOver(e: React.DragEvent) {
      if (dragIndex === null) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    },
    onDrop(e: React.DragEvent) {
      if (dragIndex === null) return;
      e.preventDefault();
      move(dragIndex, index);
      setDragIndex(null);
    },
    className: dragIndex === index ? 'opacity-40' : undefined,
  };
}

/** Another action in the same step is another form, which opens and takes the focus like a new step. */
const cardKey = (step: AutomationStep) => (step.kind === 'run_action' ? step.id + step.actionId : step.id);

export function Recipe(props: RecipeProps) {
  const { testId, steps, needsStep, depth = 0, catalog, issues, inLoop = false, startAt } = props;
  const recipe = useRecipe(props);
  const { entries, added, addAt, replaceAt, move, setAt, setDragIndex, running } = recipe;
  return (
    <div data-testid={testId} className="flex flex-col gap-[8px]">
      {entries.map(({ step, before }, i) => {
        const shared = {
          index: i,
          count: steps.length,
          move: (to: number) => move(i, to),
          initialOpen: step.id === added || step.id === startAt,
          insert: addAt(i, before),
          onChange: (next: AutomationStep | null) => setAt(i, next),
          tokens: before,
          catalog,
          issues,
          inLoop,
          onDragStart: () => setDragIndex(i),
          onDragEnd: () => setDragIndex(null),
        };
        return (
          <div key={cardKey(step)} {...dragTarget(i, recipe)}>
            {isBlock(step) ? (
              <BlockCard {...shared} step={step} depth={depth} />
            ) : (
              <StepCard {...shared} step={step as LeafStep} onReplace={(choice) => replaceAt(i, before, choice)} />
            )}
          </div>
        );
      })}
      <AddStepMenu {...addAt(steps.length, running)} missing={needsStep && steps.length === 0} />
    </div>
  );
}
