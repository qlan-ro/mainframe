/** The two always-mounted automations components: the ⌘⇧A shortcut, the boot load behind the rail badge, the WS store patches and the toasts. */
import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AutomationInteractionSummary, AutomationRunSummary, AutomationSummary, DaemonEvent } from '../contract';

type Listener = (event: DaemonEvent) => void;
const { listeners, subscribe, toasts, connection } = vi.hoisted(() => {
  const listeners: Listener[] = [];
  const subscribe = (listener: Listener) => {
    listeners.push(listener);
    return () => {};
  };
  const connection = { connected: true, changed: () => {} };
  return { listeners, subscribe, toasts: [] as unknown[][], connection };
});

vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: subscribe,
    get connected() {
      return connection.connected;
    },
    subscribeConnection: (changed: () => void) => {
      connection.changed = changed;
      return () => {};
    },
  },
}));
vi.mock('@/lib/toast', () => {
  const channel =
    (name: string) =>
    (...args: unknown[]) =>
      toasts.push([name, ...args]);
  return { mfToast: Object.assign(channel('toast'), { success: channel('success'), error: channel('error') }) };
});

import { shortcutAction } from '@/features/shortcuts/action-store';
import { useUiPrefs } from '@/store/ui-prefs';
import { AutomationsHost } from '../AutomationsHost';
import { AutomationsRuntime } from '../AutomationsRuntime';
import { createFakeGateway } from '../data/__tests__/fake-gateway';
import type { AutomationsGateway } from '../data/gateway';
import { EMPTY_LIBRARY } from '../data/library-cache';
import { useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';

const DEFINITION: AutomationSummary = {
  id: 'auto-1',
  name: 'Daily standup',
  scope: 'global',
  projectId: null,
  enabled: true,
  definition: { triggers: [], steps: [] },
  createdAt: 1,
  updatedAt: 1,
};
const RUN: AutomationRunSummary = {
  id: 'run-1',
  automationId: 'auto-1',
  status: 'running',
  trigger: { kind: 'manual' },
  startedAt: 1,
  finishedAt: null,
  error: null,
};
const INTERACTION: AutomationInteractionSummary = {
  id: 'int-1',
  runId: 'run-1',
  stepRef: 'ask-1',
  title: 'Pick one',
  fields: [],
  status: 'pending',
  createdAt: 1,
  resolvedAt: null,
};

const emit = (event: DaemonEvent) => act(() => listeners.forEach((listener) => listener(event)));
const library = () => useAutomationsStore.getState();

/** Awaits the boot load, so its response cannot land over a later event. */
async function mount(gateway: Partial<AutomationsGateway> = {}) {
  useAutomationsStore.setState({ gateway: createFakeGateway({ onEvent: subscribe, ...gateway }) });
  await act(async () => void render(<AutomationsRuntime />));
}

beforeEach(() => {
  listeners.length = 0;
  toasts.length = 0;
  useUiPrefs.setState({ sidebarView: 'chats' });
  useAutomationsNav.setState({ editorTarget: null, detailsAutomationId: null, selectedRunId: null });
  useAutomationsStore.setState({ libraries: {}, interactions: [] });
});

it('the shortcut shows the Automations rail view and keeps the open automation', () => {
  useAutomationsNav.setState({ detailsAutomationId: 'auto-1' });
  render(<AutomationsHost />);
  shortcutAction('app.automations')?.(0);
  expect(useUiPrefs.getState().sidebarView).toBe('automations');
  expect(useAutomationsNav.getState().detailsAutomationId).toBe('auto-1');
});

it('loads the pending interactions at boot without fetching any library', async () => {
  const listAutomations = vi.fn(async () => []);
  await mount({ listInteractions: async () => [INTERACTION], listAutomations });
  expect(library().interactions).toEqual([INTERACTION]);
  expect(library().libraries).toEqual({});
  expect(listAutomations).not.toHaveBeenCalled();
});

it('reads the pending interactions again once the connection is back', async () => {
  const listInteractions = vi.fn(async () => [] as AutomationInteractionSummary[]);
  await mount({ listInteractions });
  listInteractions.mockResolvedValue([INTERACTION]);
  for (const connected of [false, true]) {
    connection.connected = connected;
    await act(async () => connection.changed());
  }
  expect(library().interactions).toEqual([INTERACTION]);
});

it('patches runs and pending interactions from daemon events, without duplicates', async () => {
  useAutomationsStore.setState({ libraries: { all: { ...EMPTY_LIBRARY, definitions: [DEFINITION] } } });
  await mount();

  emit({ type: 'automation.run.updated', run: RUN });
  expect(library().libraries.all!.runs).toEqual([RUN]);
  const done = { ...RUN, status: 'succeeded' as const, finishedAt: 2 };
  emit({ type: 'automation.run.updated', run: done });
  expect(library().libraries.all!.runs).toEqual([done]);

  emit({ type: 'automation.interaction.created', interaction: INTERACTION });
  emit({ type: 'automation.interaction.created', interaction: INTERACTION });
  expect(library().interactions).toEqual([INTERACTION]);
  emit({ type: 'automation.interaction.resolved', interactionId: 'int-1', runId: 'run-1' });
  expect(library().interactions).toEqual([]);

  expect(toasts).toEqual([]);
});

const message = { title: 'Daily health log', body: 'Waiting for you' };
const notification = { type: 'automation.notification', runId: 'run-1', automationId: 'auto-1', ...message } as const;
const completed = { type: 'automation.completed', runId: 'run-1', automationId: 'auto-1', automationName: 'Standup' };
const shown = { type: 'info', title: message.title, description: message.body };
const viewRun = { action: { label: 'View run', onClick: expect.any(Function) } };
const STAYS = { view: 'chats', automation: null, run: null };
const OPENS_RUN = { view: 'automations', automation: 'auto-1', run: 'run-1' };

it.each<[string, DaemonEvent, unknown[], typeof STAYS | typeof OPENS_RUN]>([
  [
    'a run notification links to its run',
    { ...notification, links: { runId: 'run-1', chatIds: [] } },
    ['toast', { ...shown, ...viewRun }],
    OPENS_RUN,
  ],
  [
    'a run notification with chats links to the first chat instead',
    { ...notification, links: { runId: 'run-1', chatIds: ['chat-1', 'chat-2'] } },
    ['toast', { ...shown, chatId: 'chat-1' }],
    STAYS,
  ],
  [
    'a succeeded run',
    { ...completed, status: 'succeeded', result: 'ok' } as DaemonEvent,
    ['success', 'Standup finished', viewRun],
    OPENS_RUN,
  ],
  [
    'a failed run says why',
    { ...completed, status: 'failed', result: 'worktree was locked' } as DaemonEvent,
    ['error', 'Standup failed', { description: 'worktree was locked', ...viewRun }],
    OPENS_RUN,
  ],
  ['a notification with no run or chat', { type: 'notification.created', ...message }, ['toast', shown], STAYS],
  [
    'a notification with a chat',
    { type: 'notification.created', ...message, links: { chatIds: ['chat-1'] } },
    ['toast', { ...shown, chatId: 'chat-1' }],
    STAYS,
  ],
])('toasts %s', async (_name, event, toast, lands) => {
  await mount();
  emit(event);
  expect(toasts).toEqual([toast]);

  (toasts[0]!.slice(-1)[0] as { action?: { onClick: () => void } }).action?.onClick();
  const { detailsAutomationId, selectedRunId } = useAutomationsNav.getState();
  expect({ view: useUiPrefs.getState().sidebarView, automation: detailsAutomationId, run: selectedRunId }).toEqual(
    lands,
  );
});
