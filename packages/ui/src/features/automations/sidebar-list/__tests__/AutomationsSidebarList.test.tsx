/** AutomationsSidebarList — the sidebar's Automations view: "New automation" plus one row per automation. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Chat, DaemonEvent } from '@qlan-ro/mainframe-types';
import { SidebarProvider } from '@/components/ui/sidebar';
import { requestConfirm } from '@/lib/confirm-bridge';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';

import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationEvents } from '../../data/use-automation-events';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import type { AutomationSummary, AutomationTrigger } from '../../contract';
import type { AutomationsGateway } from '../../data/gateway';
import { AutomationsSidebarList } from '../AutomationsSidebarList';

vi.mock('@/lib/confirm-bridge', () => ({ requestConfirm: vi.fn() }));

const local = vi.hoisted(() => ({ projects: [] as { id: string; name: string }[] }));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => local }));

const daemon = vi.hoisted(() => ({
  emit: (_event: DaemonEvent): void => {},
  getChat: vi.fn(),
  connected: true,
  watchers: new Set<() => void>(),
  connectionChanged: (): void => daemon.watchers.forEach((changed) => changed()),
}));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (listener: (event: DaemonEvent) => void) => {
      daemon.emit = listener;
      return () => {};
    },
    get connected() {
      return daemon.connected;
    },
    subscribeConnection: (listener: () => void) => {
      daemon.watchers.add(listener);
      return () => daemon.watchers.delete(listener);
    },
  },
}));
vi.mock('@/lib/api/chats', async (original) => ({
  ...(await original<typeof import('@/lib/api/chats')>()),
  getChat: daemon.getChat,
}));

function automation(id: string, name: string): AutomationSummary {
  const definition = { triggers: [], steps: [] };
  return { id, name, scope: 'global', projectId: null, enabled: true, definition, createdAt: 1, updatedAt: 1 };
}

function Events() {
  useAutomationEvents();
  return null;
}

/** The connection drops and comes back. */
function reconnect() {
  for (const connected of [false, true]) {
    daemon.connected = connected;
    act(() => daemon.connectionChanged());
  }
}

type NavState = ReturnType<typeof useAutomationsNav.getState>;

function mountList(nav: Partial<NavState> = {}) {
  useAutomationsNav.setState({
    editorTarget: null,
    describeOpen: false,
    detailsAutomationId: null,
    selectedRunId: null,
    ...nav,
  });
  render(
    <DaemonPortProvider port={0}>
      <SidebarProvider>
        <Events />
        <AutomationsSidebarList />
      </SidebarProvider>
    </DaemonPortProvider>,
  );
}

async function renderList(nav?: Partial<NavState>) {
  mountList(nav);
  return screen.findAllByTestId(/^automations-sidebar-row-a/);
}

beforeEach(() => {
  local.projects = [];
  useAutomationsStore.setState({
    libraries: {},
    waitingAgents: {},
    interactions: [],
    gateway: createFakeGateway({
      listAutomations: async () => [automation('a1', 'Daily standup'), automation('a2', 'Nightly backup')],
      listRuns: async (automationId) =>
        automationId === 'a1'
          ? [
              {
                id: 'r1',
                automationId,
                status: 'succeeded',
                trigger: { kind: 'manual' },
                startedAt: Date.now() - 5.5 * 60_000,
                finishedAt: null,
                error: null,
              },
            ]
          : [],
    }),
  });
});

it('"New automation" opens the editor on a new draft', async () => {
  await renderList();
  const button = screen.getByTestId('automations-sidebar-new');
  expect(button).toHaveTextContent('New automation');
  await userEvent.click(button);
  expect(useAutomationsNav.getState().editorTarget).toEqual({ mode: 'new' });
});

it('shows each name without past times, and a row click opens its details', async () => {
  const rows = await renderList();
  expect(rows.map((row) => row.textContent)).toEqual(['Daily standup', 'Nightly backup']);
  await userEvent.click(rows[1]!);
  expect(useAutomationsNav.getState().detailsAutomationId).toBe('a2');
});

it('says a failed load failed, never that there are none, and Retry reads the list again', async () => {
  const listAutomations = vi
    .fn()
    .mockRejectedValueOnce(new Error('Daemon is down'))
    .mockResolvedValue([automation('a1', 'Daily standup')]);
  useAutomationsStore.setState({ gateway: createFakeGateway({ listAutomations }) });
  mountList();
  expect(screen.getByTestId('automations-sidebar-loading')).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load automations · Daemon is down');
  await userEvent.click(screen.getByTestId('automations-sidebar-retry'));
  expect(await screen.findByTestId('automations-sidebar-row-a1')).toBeInTheDocument();
});

it('keeps the error, and the focus on Retry, while it reads a list again that keeps failing', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const listAutomations = vi
      .fn<AutomationsGateway['listAutomations']>()
      .mockRejectedValue(new Error('Daemon is down'));
    useAutomationsStore.setState({ gateway: createFakeGateway({ listAutomations }) });
    mountList();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    act(() => retry.focus());
    let answer = () => {};
    listAutomations.mockReturnValueOnce(new Promise((_, reject) => (answer = () => reject(new Error('Still down')))));
    act(() => void vi.advanceTimersByTime(30_000));
    expect(listAutomations).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load automations · Daemon is down');
    await act(async () => answer());
    expect(screen.getByRole('alert')).toHaveTextContent('Still down');
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus();
  } finally {
    vi.useRealTimers();
  }
});

it.each<[string, Partial<NavState>, string[]]>([
  ['the open automation', { detailsAutomationId: 'a1' }, ['true', 'false']],
  [
    'the automation being edited',
    { detailsAutomationId: 'a1', editorTarget: { mode: 'edit', automationId: 'a1' } },
    ['true', 'false'],
  ],
  ['nothing under a new draft', { detailsAutomationId: 'a1', editorTarget: { mode: 'new' } }, ['false', 'false']],
  ['nothing under Describe', { detailsAutomationId: 'a1', describeOpen: true }, ['false', 'false']],
])('highlights %s', async (_name, nav, pressed) => {
  const rows = await renderList(nav);
  expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(pressed);
  const showingDetails = !nav.editorTarget && !nav.describeOpen;
  expect(!!screen.queryByTestId('automations-runs-row-r1')).toBe(showingDetails);
});

it.each([
  [1, 0],
  [2, 1],
])('with %i projects, %i of the rows says its project', async (count, badges) => {
  local.projects = [
    { id: 'p1', name: 'Mainframe' },
    { id: 'p2', name: 'Sidecar' },
  ].slice(0, count);
  const inProject: AutomationSummary = { ...automation('a1', 'Daily standup'), scope: 'project', projectId: 'p1' };
  useAutomationsStore.setState({
    gateway: createFakeGateway({ listAutomations: async () => [inProject, automation('a2', 'Everywhere')] }),
  });
  await renderList();
  expect(screen.queryAllByTestId(/^automations-sidebar-row-project-/)).toHaveLength(badges);
});

it('needs you while the agent of a run waits for a permission, also one asked before the app opened', async () => {
  const run = { id: 'r1', automationId: 'a1', status: 'waiting', trigger: { kind: 'schedule' } } as const;
  const step = { stepRef: 's#0', stepId: 's', kind: 'ask_agent', chatId: 'chat-1' } as const;
  const getRunTimeline = vi.fn().mockResolvedValue([{ ...step, status: 'waiting' }]);
  useAutomationsStore.setState({
    gateway: createFakeGateway({
      listAutomations: async () => [automation('a1', 'Daily standup')],
      listRuns: async () => [{ ...run, startedAt: 1, finishedAt: null, error: null }],
      getRunTimeline,
    }),
  });
  const chat = { id: 'chat-1', automationRunId: 'r1' } as Chat;
  daemon.getChat.mockResolvedValue({ ...chat, displayStatus: 'waiting' });
  await renderList();
  const status = () => screen.getByTestId('automations-sidebar-row-status').getAttribute('data-status');
  await waitFor(() => expect(status()).toBe('needs-you'));

  const update = (displayStatus: Chat['displayStatus']) =>
    act(() => daemon.emit({ type: 'chat.updated', chat: { ...chat, displayStatus } }));
  update('working');
  expect(status()).toBe('running');
  update('waiting');
  expect(status()).toBe('needs-you');

  getRunTimeline.mockResolvedValue([{ ...step, status: 'succeeded' }]);
  daemon.getChat.mockResolvedValue({ ...chat, displayStatus: 'idle' });
  reconnect();
  await waitFor(() => expect(status()).toBe('running'));
});

it('shows a run that failed while the connection was down once it is back', async () => {
  const run = { id: 'r1', automationId: 'a1', trigger: { kind: 'manual' }, startedAt: 1 } as const;
  const listRuns = vi.fn<AutomationsGateway['listRuns']>();
  listRuns.mockResolvedValue([{ ...run, status: 'running', finishedAt: null, error: null }]);
  useAutomationsStore.setState({
    gateway: createFakeGateway({ listAutomations: async () => [automation('a1', 'Daily standup')], listRuns }),
  });
  await renderList();
  const status = screen.getByTestId('automations-sidebar-row-status');
  expect(status).toHaveAttribute('data-status', 'running');
  listRuns.mockResolvedValue([{ ...run, status: 'failed', finishedAt: 2, error: 'No space left' }]);
  reconnect();
  await waitFor(() => expect(status).toHaveAttribute('data-status', 'failed'));
});

it('gives the date of a run that is more than a week away', async () => {
  const nextRunAt = Date.now() + 40 * 86_400_000;
  useAutomationsStore.setState({
    gateway: createFakeGateway({ listAutomations: async () => [{ ...automation('a1', 'Yearly'), nextRunAt }] }),
  });
  await renderList();
  const date = new Date(nextRunAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
  expect(screen.getByTestId('automations-sidebar-row-status')).toHaveTextContent(date);
});

it('says what starts an automation that has no next run, also when it is off', async () => {
  const schedule = { type: 'weekdays', at: '06:00' } as const;
  const weekdays = { id: 't', kind: 'schedule', schedule, onMissed: 'skip' } as AutomationTrigger;
  const started = (id: string, trigger: AutomationTrigger, enabled = true) => ({
    ...automation(id, id),
    enabled,
    definition: { triggers: [trigger], steps: [] },
  });
  useAutomationsStore.setState({
    gateway: createFakeGateway({
      listAutomations: async () => [
        started('a1', { id: 't', kind: 'webhook' } as AutomationTrigger),
        started('a2', weekdays, false),
      ],
    }),
  });
  await renderList();
  const says = screen.getAllByTestId('automations-sidebar-row-status').map((status) => status.textContent);
  expect(says).toEqual(['Webhook', expect.stringMatching(/^Weekdays .*6:00/)]);
});

it('reads only the automations again as time passes, not every run history', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const listRuns = vi.fn(async () => []);
    const listAutomations = vi.fn(async () => [automation('a1', 'Before')]);
    useAutomationsStore.setState({ gateway: createFakeGateway({ listAutomations, listRuns }) });
    await renderList();
    listRuns.mockClear();
    listAutomations.mockResolvedValue([automation('a1', 'After')]);
    act(() => void vi.advanceTimersByTime(30_000));
    expect(await screen.findByText('After')).toBeInTheDocument();
    expect(listRuns).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('deleting the automation being edited closes its editor, unsaved changes and all', async () => {
  const rows = await renderList({ detailsAutomationId: 'a1', editorTarget: { mode: 'edit', automationId: 'a1' } });
  act(() => useAutomationsNav.getState().setEditorDirty(true));
  vi.mocked(requestConfirm).mockImplementation(async ({ action }) => {
    await action?.();
    return true;
  });
  await userEvent.pointer({ keys: '[MouseRight]', target: rows[0]! });
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  await waitFor(() =>
    expect(useAutomationsNav.getState()).toMatchObject({
      editorTarget: null,
      editorDirty: false,
      detailsAutomationId: null,
    }),
  );
});
