/** What is typed into a run's question and not sent, over the real run list and run view. */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { daemonWs } from '@/lib/daemon/ws-client';
import { forgetWorkers } from '@/lib/unsent-shelf';
import type { AutomationInteractionSummary, AutomationRunSummary, DaemonEvent } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { EMPTY_LIBRARY, runsForAutomation } from '../../data/library-cache';
import { useAutomationEvents } from '../../data/use-automation-events';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { AutomationDetails } from '../AutomationDetails';
import { RunHistory } from '../RunHistory';

vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));

const ASK: AutomationInteractionSummary = {
  id: 'ix-1',
  runId: 'waiting',
  stepRef: 's1',
  title: 'Ship it?',
  fields: [
    { key: 'why', type: 'text', label: 'Why' },
    { key: 'when', type: 'text', label: 'When' },
  ],
  status: 'pending',
  createdAt: 1,
  resolvedAt: null,
};
const run = (id: string, status: AutomationRunSummary['status']): AutomationRunSummary => ({
  id,
  automationId: 'auto-1',
  status,
  trigger: { kind: 'schedule' },
  startedAt: 1,
  finishedAt: null,
  error: null,
});
const AUTOMATION = {
  id: 'auto-1',
  name: 'Release',
  scope: 'global' as const,
  projectId: null,
  enabled: true,
  definition: { triggers: [], steps: [] },
  createdAt: 1,
  updatedAt: 1,
};
const store = () => useAutomationsStore.getState();
const respondInteraction = vi.fn(async () => {});

function View() {
  useAutomationEvents();
  const runs = runsForAutomation(
    useAutomationsStore((s) => s.libraries),
    'auto-1',
  );
  const { selectedRunId, selectRun } = useAutomationsNav();
  return (
    <>
      <RunHistory
        runs={runs}
        runsUnknown={false}
        loadError={null}
        onRetry={() => {}}
        selectedRunId={selectedRunId}
        onSelect={selectRun}
      />
      <AutomationDetails />
    </>
  );
}

function seed() {
  const runs = [run('waiting', 'waiting'), run('older', 'succeeded')];
  useAutomationsStore.setState({
    interactions: [ASK],
    libraries: { all: { ...EMPTY_LIBRARY, definitions: [AUTOMATION], runs, loadedAt: 1 } },
  });
  useAutomationsNav.setState({ detailsAutomationId: 'auto-1', selectedRunId: 'waiting', editorTarget: null });
}
let push: (event: DaemonEvent) => void = () => {};
const field = (name: string) => screen.findByRole('textbox', { name });
const open = (id: string) => userEvent.click(screen.getByTestId(`automations-runs-row-${id}`));
async function leaveAndReturn() {
  await open('older');
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  await open('waiting');
}

beforeEach(() => {
  forgetWorkers(() => true);
  respondInteraction.mockClear();
  vi.spyOn(daemonWs, 'onEvent').mockImplementation((listener) => {
    push = listener;
    return () => {};
  });
  useAutomationsStore.setState({
    gateway: createFakeGateway({
      respondInteraction,
      getRunTimeline: async (id) =>
        id === 'waiting'
          ? [{ stepRef: 's1', stepId: 's1', kind: 'ask_me', status: 'waiting', interactionId: 'ix-1' }]
          : [],
    }),
  });
  seed();
});
afterEach(() => vi.restoreAllMocks());

it('keeps the answers and the question while another run is on screen, and sends them', async () => {
  render(<View />);
  await userEvent.type(await field('Why'), 'It is ready');
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  await userEvent.type(await field('When'), 'Mon');
  await leaveAndReturn();

  await userEvent.type(await field('When'), 'day');
  expect(await field('When')).toHaveValue('Monday');
  await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
  expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { why: 'It is ready', when: 'Monday' });
});

it.each<[string, () => unknown]>([
  [
    'it is answered elsewhere',
    () => push({ type: 'automation.interaction.resolved', interactionId: 'ix-1' } as DaemonEvent),
  ],
  [
    'its run is stopped',
    () => push({ type: 'automation.run.updated', run: run('waiting', 'cancelled') } as DaemonEvent),
  ],
  ['its automation is deleted', () => store().removeDefinition('auto-1')],
  ['the worker no longer lists it', () => store().loadInteractions()],
  ['its worker is removed or you sign out', () => forgetWorkers(() => true)],
])('drops them once %s', async (_, end) => {
  const first = render(<View />);
  await userEvent.type(await field('Why'), 'It is ready');
  await act(async () => void (await end()));
  first.unmount();
  seed();
  render(<View />);
  expect(await field('Why')).toHaveValue('');
});
