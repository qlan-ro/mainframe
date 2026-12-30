/** What an automation's first try offers, and the report a finished run starts with. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AutomationRunSummary, AutomationSummary } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import type { AutomationsGateway } from '../../data/gateway';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { resetAutomationsNav, useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { AutomationDetails } from '../AutomationDetails';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));

const AUTOMATION: AutomationSummary = {
  id: 'auto-1',
  name: 'Daily standup',
  scope: 'project',
  projectId: 'proj-1',
  enabled: true,
  definition: { triggers: [], steps: [] },
  createdAt: 1,
  updatedAt: 1,
};

const run = (id: string, startedAt: number, automationId = 'auto-1'): AutomationRunSummary => ({
  id,
  automationId,
  status: 'succeeded',
  trigger: { kind: 'schedule' },
  startedAt,
  finishedAt: startedAt + 5000,
  error: null,
});

const nav = () => useAutomationsNav.getState();
const click = (id: string) => userEvent.click(screen.getByTestId(`automations-${id}`));

function seed(automation: AutomationSummary, runs: AutomationRunSummary[] = []) {
  useAutomationsStore.setState({ libraries: { 'proj-1': { ...EMPTY_LIBRARY, definitions: [automation], runs } } });
}

function open(gateway: Partial<AutomationsGateway>) {
  useAutomationsStore.setState({ gateway: createFakeGateway(gateway) });
  render(<AutomationDetails />);
}

beforeEach(() => {
  resetAutomationsNav();
  nav().openDetails('auto-1');
  useAutomationsStore.setState({ catalog: [], scopeProjectId: null });
});

it('offers a first try of an automation that never ran, shows its report, and leads back to the request', async () => {
  const step = { id: 's1', kind: 'ask_agent' as const, prompt: ['List what was merged'] };
  const definition = { triggers: [], steps: [step] };
  seed({ ...AUTOMATION, definition, nextRunAt: new Date(2099, 11, 18, 16, 0).getTime() });
  const output = JSON.stringify({ chatId: 'c', result: '## 4 merged\n\n- Keep the draft' });
  open({
    startRun: async (id) => ({ ...run('try', Date.now(), id), trigger: { kind: 'manual' } }),
    getRunTimeline: async () => [
      { stepRef: 's1', stepId: 's1', kind: 'ask_agent', status: 'succeeded', outputPreview: output },
    ],
  });
  expect(screen.getByTestId('automations-first-try')).toHaveTextContent(/on Friday, December 18 at/);
  expect(screen.queryByTestId('automations-details-run')).not.toBeInTheDocument();
  await click('first-try-run');
  const report = await screen.findByTestId('automations-run-report');
  expect(within(report).getByRole('heading', { name: '4 merged' })).toBeInTheDocument();
  await click('run-change');
  expect(nav().editorTarget).toEqual({ mode: 'edit', automationId: 'auto-1', focus: { key: 'step:s1' } });
});

it('a run that a trigger started shows its report without the question of a first try', async () => {
  seed(AUTOMATION, [run('r1', 500)]);
  const outputPreview = JSON.stringify({ result: 'Nothing merged' });
  open({
    getRunTimeline: async () => [
      { stepRef: 's1', stepId: 's1', kind: 'ask_agent', status: 'succeeded', outputPreview },
    ],
  });
  expect(await screen.findByTestId('automations-run-report')).toHaveTextContent('Nothing merged');
  expect(screen.queryByTestId('automations-run-change')).not.toBeInTheDocument();
});
