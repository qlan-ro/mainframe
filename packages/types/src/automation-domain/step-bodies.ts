import type { AutomationStep } from '../automation.js';

/** Every step list nested directly under a step, in authoring order. */
export function childBodies(step: AutomationStep): AutomationStep[][] {
  switch (step.kind) {
    case 'if':
      return [step.then, step.otherwise];
    case 'repeat':
    case 'loop':
    case 'retry':
      return [step.steps];
    case 'parallel':
      return step.branches;
    default:
      return [];
  }
}
