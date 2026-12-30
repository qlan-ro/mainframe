/** What the run view takes from the recorded outputs. */
import { CUT, decode, object } from '@qlan-ro/mainframe-client-core/automations/step-result';
import type { AutomationRunSummary, AutomationStep, AutomationTimelineEntry } from '../contract';
import { innerSteps } from '../editor/confirm-step-loss';

/** The recorded lists too long for the timeline that a repeat goes through. */
export function cutLists(steps: AutomationStep[], timeline: AutomationTimelineEntry[]): string[] {
  const sources = new Set(
    steps.flatMap(function sourcesOf(step): string[] {
      const inner = innerSteps(step).flatMap(sourcesOf);
      return step.kind === 'repeat' ? [step.items.stepId, ...inner] : inner;
    }),
  );
  return timeline
    .filter(({ stepId, outputPreview }) => sources.has(stepId) && CUT.test(outputPreview ?? ''))
    .map(({ stepRef }) => stepRef);
}

/** What the last agent of a finished run wrote, when that is a text. */
export function reportOf(
  run: AutomationRunSummary,
  timeline: AutomationTimelineEntry[],
): { stepId: string; text: string } | undefined {
  if (run.status !== 'succeeded') return;
  const agent = timeline.filter((entry) => entry.kind === 'ask_agent' && entry.stepRef === entry.stepId).pop();
  const output = decode(agent?.outputPreview);
  const text = object(output) && typeof output.result === 'string' ? output.result.trim() : '';
  return agent && text ? { stepId: agent.stepId, text } : undefined;
}

export function repeatItems(raw: string | undefined, output: string, field?: string) {
  const result = decode(raw);
  if (!object(result)) return;
  const value = result[output];
  const items = field && object(value) ? value[field] : value;
  return Array.isArray(items) ? items : undefined;
}
