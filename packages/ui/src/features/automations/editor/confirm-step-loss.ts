import { requestConfirm } from '@/lib/confirm-bridge';
import type { AutomationStep } from '../contract';

export function innerSteps(step: AutomationStep): AutomationStep[] {
  switch (step.kind) {
    case 'if':
      return [...step.then, ...step.otherwise];
    case 'repeat':
    case 'loop':
    case 'retry':
      return step.steps;
    case 'parallel':
      return step.branches.flat();
    default:
      return [];
  }
}

const countSteps = (steps: AutomationStep[]): number =>
  steps.reduce((total, step) => total + 1 + countSteps(innerSteps(step)), 0);

/** A block takes its steps with it, so one that holds any asks first. */
export async function confirmBlockRemoval(block: AutomationStep, name: string): Promise<boolean> {
  const count = countSteps(innerSteps(block));
  if (count === 0) return true;
  const it = count === 1 ? 'it' : 'them';
  return requestConfirm({
    title: 'Remove this block?',
    body: `“${name}” has ${count} step${count === 1 ? '' : 's'} in it. Removing the block removes ${it} too. This can't be undone.`,
    confirmLabel: 'Remove block',
    destructive: true,
    testid: `automations-step-delete-confirm-${block.id}`,
  });
}
