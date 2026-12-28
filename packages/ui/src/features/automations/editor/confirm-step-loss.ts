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

interface StepLoss {
  what: 'block' | 'branch';
  name: string;
  steps: AutomationStep[];
  testid: string;
}

/** The editor has no undo, so removing something that holds steps asks first. */
export async function confirmStepLoss({ what, name, steps, testid }: StepLoss): Promise<boolean> {
  if (steps.length === 0) return true;
  const count = countSteps(steps);
  return requestConfirm({
    title: `Remove this ${what}?`,
    body: `${name} has ${count} step${count === 1 ? '' : 's'} in it. Removing the ${what} removes ${count === 1 ? 'it' : 'them'} too. This can't be undone.`,
    confirmLabel: `Remove ${what}`,
    destructive: true,
    testid,
  });
}

export const confirmBlockRemoval = (block: AutomationStep, name: string) =>
  confirmStepLoss({
    what: 'block',
    name: `“${name}”`,
    steps: innerSteps(block),
    testid: `automations-step-delete-confirm-${block.id}`,
  });
