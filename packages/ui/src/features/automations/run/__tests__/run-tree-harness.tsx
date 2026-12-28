/** A run of the given steps, drawn from records shaped like the daemon's, and read back as an outline. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AutomationRunSummary, AutomationStep, AutomationTimelineEntry } from '../../contract';
import type { AutomationsGateway } from '../../data/gateway';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { useAutomationsStore } from '../../data/use-automations-store';
import { RunTrace } from '../RunTrace';

export const notify = (id: string, keepGoing = false): AutomationStep => ({
  id,
  kind: 'notify',
  message: [],
  keepGoing,
});
const ITEMS = { stepId: 'list', output: 'prs' };
export const repeat = (id: string, ...steps: AutomationStep[]): AutomationStep => ({
  id,
  kind: 'repeat',
  items: ITEMS,
  steps,
});
export const retry = (id: string, maxAttempts: number, ...steps: AutomationStep[]): AutomationStep => ({
  id,
  kind: 'retry',
  maxAttempts,
  steps,
});
export const loop = (id: string, maxIterations: number, ...steps: AutomationStep[]): AutomationStep => ({
  id,
  kind: 'loop',
  mode: 'until',
  match: 'all',
  conditions: [],
  maxIterations,
  steps,
});
export const when = (id: string, then: AutomationStep[], otherwise: AutomationStep[] = []): AutomationStep => ({
  id,
  kind: 'if',
  match: 'all',
  conditions: [],
  then,
  otherwise,
});

export type Status = AutomationTimelineEntry['status'];
export const record = (stepRef: string, status: Status = 'succeeded'): AutomationTimelineEntry => ({
  stepRef,
  stepId: stepRef.split('#')[0]!,
  kind: 'notify',
  status,
  error: status === 'failed' ? `${stepRef} broke` : null,
});

export async function show(
  steps: AutomationStep[],
  records: AutomationTimelineEntry[],
  run: Partial<AutomationRunSummary> = {},
  gateway: Partial<AutomationsGateway> = {},
) {
  const definition = { triggers: [], steps };
  const automation = {
    id: 'a',
    name: 'A',
    scope: 'global',
    projectId: null,
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
  };
  const summary: AutomationRunSummary = {
    id: 'run-1',
    automationId: 'a',
    status: 'succeeded',
    trigger: { kind: 'manual' },
    startedAt: 1,
    finishedAt: 2,
    error: null,
    ...run,
  };
  const sorted = [...records].sort((a, b) => (a.stepRef < b.stepRef ? -1 : 1));
  useAutomationsStore.setState({
    libraries: {
      all: { ...EMPTY_LIBRARY, definitions: [{ ...automation, scope: 'global', definition }], runs: [summary] },
    },
    gateway: createFakeGateway({ getRunTimeline: async () => sorted, ...gateway }),
  });
  render(<RunTrace runId="run-1" />);
  await screen.findAllByRole('img');
}

/** Opens every folded row, also the ones inside a row just opened. */
export async function openAll() {
  const closed = () =>
    screen.queryAllByTestId(/-toggle$/).filter((toggle) => toggle.getAttribute('aria-expanded') === 'false');
  for (let next = closed(); next.length > 0; next = closed()) await userEvent.click(next[0]!);
}

/** The drawn tree as indented lines: `ref status` per row, the label per group. A step that has not run counts too. */
export function outline(root: HTMLElement = screen.getByTestId('automations-run-timeline'), depth = 0): string[] {
  return [...root.children].flatMap((child) => {
    const el = child as HTMLElement;
    const id = el.dataset.testid ?? '';
    const row = /^automations-run-(?:step|upcoming)-((?:(?!-(?:group|form|error|output|toggle|kept)).)+)$/.exec(id);
    if (row) {
      const mark = within(el).getAllByRole('img')[0]!.dataset.status;
      return [`${'  '.repeat(depth)}${row[1]} ${mark}`, ...outline(el, depth + 1)];
    }
    if (/-group-\w+$/.test(id)) {
      return [`${'  '.repeat(depth)}[${el.getAttribute('aria-label')}]`, ...outline(el, depth + 1)];
    }
    return outline(el, depth);
  });
}
