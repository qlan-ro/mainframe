/** The single per-automation view, driven through the nav and data stores the way the app drives it. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestConfirm } from '@/lib/confirm-bridge';
import type { AutomationRunSummary, AutomationSummary } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import type { AutomationsGateway } from '../../data/gateway';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { resetAutomationsNav, useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { ViewHeaderSlot } from '@/lib/view-header';
import { RunHistory } from '../RunHistory';
import { runsForAutomation } from '../../data/library-cache';
import { AutomationDetails } from '../AutomationDetails';

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'proj-1', name: 'Mainframe' }] }),
}));
vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm: vi.fn() }));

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
const runRows = () =>
  screen
    .queryAllByTestId(/^automations-runs-row-/)
    .map((row) => row.dataset.testid!.replace('automations-runs-row-', ''));

/** Seeds one project's library, not the 'all' entry the modal scope reads: details resolves across every loaded scope. */
function seed(automation: AutomationSummary, runs: AutomationRunSummary[] = []) {
  useAutomationsStore.setState({ libraries: { 'proj-1': { ...EMPTY_LIBRARY, definitions: [automation], runs } } });
}

/** Mounts details beside the view's header row, which it portals its name and actions into. */
function open(gateway: Partial<AutomationsGateway> = {}) {
  useAutomationsStore.setState({ gateway: createFakeGateway(gateway) });
  function View() {
    const libraries = useAutomationsStore((s) => s.libraries);
    const library = libraries.all;
    const selected = useAutomationsNav((s) => s.selectedRunId);
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    return (
      <>
        <div data-testid="automations-header-slot" ref={setSlot} />
        <ViewHeaderSlot.Provider value={slot}>
          <RunHistory
            runs={runsForAutomation(libraries, 'auto-1')}
            runsUnknown={!!library?.runsUnknown.includes('auto-1')}
            loadError={library?.error ?? null}
            onRetry={() => void useAutomationsStore.getState().loadLibrary(null)}
            selectedRunId={selected}
            onSelect={nav().selectRun}
          />
          <AutomationDetails />
        </ViewHeaderSlot.Provider>
      </>
    );
  }
  render(<View />);
}

beforeEach(() => {
  resetAutomationsNav();
  nav().openDetails('auto-1');
  useAutomationsStore.setState({ catalog: [], scopeProjectId: null });
  seed(AUTOMATION);
  vi.mocked(requestConfirm).mockReset();
});

it('opens an automation that never ran on its overview, headed by its name and project', () => {
  open();
  expect(screen.getByTestId('automations-details-overview')).toBeInTheDocument();
  expect(screen.getByTestId('automations-runs-empty')).toBeInTheDocument();
  expect(screen.getByTestId('automations-header-slot')).toHaveTextContent('Daily standup');
  expect(screen.getByTestId('automations-details')).not.toHaveTextContent('Daily standup');
  expect(screen.getByTestId('automations-details-project')).toHaveTextContent('Mainframe');

  act(() => seed({ ...AUTOMATION, projectId: null }));
  expect(screen.getByTestId('automations-details-project')).toHaveTextContent('All projects');
});

it("shows a not-found state when the automation id doesn't match a definition", () => {
  useAutomationsNav.setState({ detailsAutomationId: 'missing' });
  useAutomationsStore.setState({ libraries: { all: { ...EMPTY_LIBRARY, loadedAt: 1 } } });
  open();
  expect(screen.getByTestId('automations-details-not-found')).toBeInTheDocument();
});

it('offers Retry for an automation the list could not load, and for a run history that failed', async () => {
  const listAutomations = vi.fn<AutomationsGateway['listAutomations']>().mockRejectedValueOnce(new Error('down'));
  const listRuns = vi.fn<AutomationsGateway['listRuns']>().mockRejectedValueOnce(new Error('locked'));
  listAutomations.mockResolvedValue([AUTOMATION]);
  listRuns.mockResolvedValue([run('r1', 500)]);
  useAutomationsStore.setState({ libraries: {} });
  open({ listAutomations, listRuns });
  expect(screen.getByTestId('automations-details-loading')).toBeInTheDocument();
  await act(() => useAutomationsStore.getState().loadLibrary(null));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load this automation · down');

  await click('details-retry');
  expect(await screen.findByTestId('automations-runs-error')).toHaveTextContent('Couldn’t load the runs · locked');
  expect(screen.queryByTestId('automations-runs-empty')).not.toBeInTheDocument();

  await click('runs-retry');
  expect(await screen.findByTestId('automations-runs-row-r1')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('Edit opens the editor on top of details, keeping the automation and run to come back to', async () => {
  seed(AUTOMATION, [run('r1', 500)]);
  open();
  await click('details-edit');
  expect(nav()).toMatchObject({
    editorTarget: { mode: 'edit', automationId: 'auto-1' },
    detailsAutomationId: 'auto-1',
    selectedRunId: 'r1',
  });
});

it('"Run now" starts a run of this automation and selects it in recent runs', async () => {
  seed(AUTOMATION, [run('r1', 500)]);
  open({ startRun: async (id) => run('run-new', Date.now(), id) });
  await click('details-run');
  expect(await screen.findByTestId('automations-runs-row-run-new')).toHaveAttribute('aria-pressed', 'true');
});

// The answer to "Run now" is a snapshot from before the run's first step.
it('a run that already stopped to ask stays "Question" when the answer to "Run now" lands after its update', async () => {
  seed(AUTOMATION, [run('r1', 500)]);
  const waiting = { ...run('run-new', Date.now()), status: 'waiting' as const, finishedAt: null };
  useAutomationsStore.setState({ interactions: [{ id: 'i1', runId: 'run-new', status: 'pending' } as never] });
  open({
    startRun: async () => {
      useAutomationsStore.getState().patchRun(waiting);
      return { ...waiting, status: 'running' };
    },
  });
  await click('details-run');
  const row = await screen.findByTestId('automations-runs-row-run-new');
  await waitFor(() => expect(row).toHaveAttribute('aria-pressed', 'true'));
  expect(row).toHaveTextContent('Question');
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

it('the switch disables an enabled automation', async () => {
  open({ setEnabled: async (id, enabled) => ({ ...AUTOMATION, id, enabled }) });
  await click('details-toggle');
  await waitFor(() => expect(screen.getByTestId('automations-details-toggle')).not.toBeChecked());
});

it('Delete asks first: cancelling keeps the automation open, confirming deletes it and closes details', async () => {
  seed(AUTOMATION, [run('r1', 500)]);
  const deleteAutomation = vi.fn(async () => {});
  open({ deleteAutomation });

  vi.mocked(requestConfirm)
    .mockResolvedValueOnce(false)
    .mockImplementationOnce(async ({ action }) => action!().then(() => true));
  await click('details-delete');
  expect(requestConfirm).toHaveBeenCalledOnce();
  expect(deleteAutomation).not.toHaveBeenCalled();
  expect(nav().detailsAutomationId).toBe('auto-1');

  await click('details-delete');
  await waitFor(() => expect(nav()).toMatchObject({ detailsAutomationId: null, selectedRunId: null }));
  expect(deleteAutomation).toHaveBeenCalledExactlyOnceWith('auto-1');
  expect(screen.queryByTestId(/^automations-details/)).not.toBeInTheDocument();
});

it('opens finished steps folded on recent and older runs, and stays on Overview when a new run arrives', async () => {
  const runs = [run('r-old', 500), run('r-new', 1500)];
  useAutomationsStore.setState({
    libraries: {
      'proj-1': { ...EMPTY_LIBRARY, definitions: [AUTOMATION], runs },
      all: { ...EMPTY_LIBRARY, definitions: [AUTOMATION], runs: [run('r-old', 500), run('r-other', 900, 'auto-2')] },
    },
  });
  open({
    getRunTimeline: async () => [
      { stepRef: 's1', stepId: 's1', kind: 'notify', status: 'succeeded', outputPreview: 'hi' },
    ],
  });
  expect(runRows()).toEqual(['r-new', 'r-old']);
  expect(screen.getByTestId('automations-runs-row-r-new')).toHaveAttribute('aria-pressed', 'true');
  const summary = await screen.findByTestId('automations-run-step-s1-toggle');
  expect(summary).toHaveAttribute('aria-expanded', 'false');
  await userEvent.click(summary);
  expect(screen.getByTestId('automations-run-step-s1-output')).toHaveTextContent('hi');

  await click('runs-row-r-old');
  expect(await screen.findByTestId('automations-run-step-s1')).toBeInTheDocument();
  expect(screen.queryByTestId('automations-run-step-s1-output')).not.toBeInTheDocument();

  await click('runs-overview');
  act(() => useAutomationsStore.getState().patchRun(run('r-newest', 2500)));
  expect(runRows()).toEqual(['r-newest', 'r-new', 'r-old']);
  expect(screen.getByTestId('automations-details-overview')).toBeInTheDocument();
});

it('shows a webhook that was just saved on the overview, not the latest run', async () => {
  const hook = { id: 'w1', kind: 'webhook' as const, hookId: 'hook-1' };
  seed({ ...AUTOMATION, definition: { triggers: [hook], steps: [] } }, [run('r1', 500)]);
  nav().closeEditorOnPage('auto-1', ['w1']);
  open({ registerWebhook: async () => ({ hookId: 'hook-1', url: 'http://127.0.0.1/hook-1', lastDeliveryAt: null }) });
  expect(await screen.findByTestId('automations-webhook-w1-url')).toHaveTextContent('http://127.0.0.1/hook-1');
  expect(nav().selectedRunId).toBeNull();
});

it('shows the latest run while a webhook of another automation still has to connect', async () => {
  seed(AUTOMATION, [run('r1', 500)]);
  nav().closeEditorOnPage('auto-2', ['w1']);
  nav().openDetails('auto-1');
  open();
  await waitFor(() => expect(screen.getByTestId('automations-runs-row-r1')).toHaveAttribute('aria-pressed', 'true'));
});

describe('run status in words', () => {
  const NOW = new Date(2026, 7, 5, 12, 0).getTime();
  const MINUTE = 60_000;
  const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const YESTERDAY = new Date(2026, 7, 4, 9, 5).getTime();
  const LAST_MONTH = new Date(2026, 6, 3, 18, 30).getTime();

  beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  type Ending = Partial<AutomationRunSummary>;
  it.each<[string, number, Ending, string, string]>([
    [
      'a failed run',
      NOW - 3 * MINUTE,
      { status: 'failed', finishedAt: NOW - 3 * MINUTE + 22_000 },
      '3m agoFailed',
      'failed 2m ago',
    ],
    [
      'a run still going',
      NOW - 3 * MINUTE,
      { status: 'running', finishedAt: null },
      '3m ago',
      'running, started 3m ago',
    ],
    ["yesterday's run", YESTERDAY, {}, `yesterday ${clock(YESTERDAY)}Done`, `done yesterday ${clock(YESTERDAY)}`],
    ['an old run', LAST_MONTH, {}, `Jul 3 ${clock(LAST_MONTH)}Done`, `done Jul 3 ${clock(LAST_MONTH)}`],
  ])('%s', (_name, startedAt, ending, row, header) => {
    seed(AUTOMATION, [{ ...run('r1', startedAt), ...ending }]);
    open();
    expect(screen.getByTestId('automations-runs-row-r1').textContent).toBe(row);
    expect(screen.getByTestId('automations-header-slot')).toHaveTextContent(header);
  });
});

it('names its icon-only controls', () => {
  open();
  for (const name of ['Edit', 'Delete']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Enabled' })).toBeInTheDocument();
});
