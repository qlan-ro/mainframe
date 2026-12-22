/** A running turn folds its calls into one summary row unless the viewer chose to see each step as it runs. */
export const SHOW_RUNNING_STEPS_DEFAULT = false;

export function sanitizeShowRunningSteps(value: unknown): boolean {
  return typeof value === 'boolean' ? value : SHOW_RUNNING_STEPS_DEFAULT;
}
