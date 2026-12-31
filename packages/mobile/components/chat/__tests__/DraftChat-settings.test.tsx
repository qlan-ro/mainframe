/** A new session runs with the settings its composer showed when the first message was sent. */
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Alert, AppState } from 'react-native';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Native modules and the voice engine only; the screen, stores, API client and composer are the real ones.
vi.mock('react-native', async (original) => ({
  ...(await original<object>()),
  Switch: ({ value }: { value: boolean }) => <input type="checkbox" checked={value} readOnly />,
}));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children: ReactNode }) => children }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', async (original) => {
  const Icon = () => null;
  const more = ['ArrowUp', 'Camera', 'ClipboardCheck', 'ClipboardList', 'FileText', 'Image', 'Square', 'Zap'];
  return { ...(await original<object>()), ...Object.fromEntries(more.map((name) => [name, Icon])) };
});
vi.mock('expo-router', () => ({ router: { setParams: () => {}, canGoBack: () => false, dismissTo: () => {} } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => (key === 'daemon_token_studio' ? 'pairing' : null),
}));
vi.mock('expo/fetch', () => ({}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../composer/pasted-images', () => ({ imagesFromPaste: async () => [] }));
vi.mock('../composer/PasteInputWrapper', () => ({
  PasteInputWrapper: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../voice/useNewSessionVoice', () => ({
  useNewSessionVoice: () => ({ send: () => false, around: (_text: string, send: () => unknown) => send() }),
}));
vi.mock('../../../lib/push-registration', () => ({ keepPushRegistered: () => () => {} }));

import { useAppInit } from '../../../hooks/useAppInit';
import { DraftChat } from '../DraftChat';
import { claudeWorker as daemon, WorkerSocket } from './claude-worker';
import { newSessionAdapterId, useAdaptersStore } from '../../../store/adapters';
import { useComposerDrafts } from '../../../store/composer-drafts';
import { useDraftSessionStore } from '../../../store/draft-session';
import { useProjectsStore } from '../../../store/projects';
import { useProviderSettingsStore } from '../../../store/provider-settings';
import { useServersStore } from '../../../store/servers';

beforeEach(() => {
  daemon.reset();
  vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('WebSocket', WorkerSocket);
  vi.stubGlobal('fetch', async (href: string) => {
    const { status, body } = daemon.rest(new URL(href).pathname);
    return { ok: status < 400, status, json: async () => body };
  });
  useServersStore.setState({
    servers: [{ id: 'studio', label: 'Studio', host: 'https://studio.example', pairedAt: 0 }],
    activeId: 'studio',
  });
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  useDraftSessionStore.setState({ sessions: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const LABELS: Record<string, string> = { default: 'Interactive', acceptEdits: 'Auto-edits', yolo: 'Unattended' };
/** Until the app and its worker have nothing more to tell each other. */
async function settled() {
  const deadline = Date.now() + 3_000;
  do {
    if (Date.now() > deadline) throw new Error(`${daemon.underway} worker frames still on their way after 3 s`);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
  } while (daemon.underway > 0);
}
const press = (testID: string) => fireEvent.click(screen.getByTestId(testID));
const write = (text: string) => {
  fireEvent.focus(screen.getByTestId('composer-input'));
  fireEvent.change(screen.getByTestId('composer-input'), { target: { value: text } });
};
/** What the composer says about permissions. */
const shownMode = () => screen.getByTestId('composer-chip-model').getAttribute('aria-label')?.split(' · ').at(-1);
/** What the prompts really ran with, in the same words. */
const ranWith = () => daemon.ran.map(({ mode }) => `Permission mode: ${LABELS[mode]}`);

/** The app starts, connects and reads its settings while Claude's default is Interactive. */
async function startApp() {
  useAdaptersStore.setState({ adapters: [], defaultId: null });
  useProviderSettingsStore.setState({ settings: {} });
  useProjectsStore.setState({ projects: [] });
  renderHook(() => useAppInit());
  await settled();
  expect(useServersStore.getState().status.studio).toBe('connected');
}
const appState = (state: string) => act(async () => (AppState as unknown as { emit(s: string): void }).emit(state));

/** What "+" does in app/(tabs)/sessions/index.tsx, then the screen it opens. */
async function openNewSession() {
  useDraftSessionStore.getState().init('garden', newSessionAdapterId());
  const view = render(<DraftChat />);
  await settled();
  return view;
}
async function send() {
  press(screen.queryByTestId('composer-unsent') ? 'composer-unsent-Send now' : 'composer-send');
  await settled();
}

it('shows and runs a default changed while the app stayed connected', async () => {
  await startApp();
  daemon.defaultMode = 'yolo';
  await openNewSession();
  expect(shownMode()).toBe('Permission mode: Unattended');
  write('Remove the old logs');
  await send();
  expect(ranWith()).toEqual(['Permission mode: Unattended']);
});

it('shows a default changed while the app was away, in a new session that was already open', async () => {
  await startApp();
  await openNewSession();
  await appState('background');
  daemon.defaultMode = 'yolo';
  await appState('active');
  await settled();
  expect(shownMode()).toBe('Permission mode: Unattended');
});

it('runs in the mode on screen when the default changed after it was read', async () => {
  await startApp();
  await openNewSession();
  daemon.defaultMode = 'yolo';
  write('Remove the old logs');
  await send();
  expect(ranWith()).toEqual(['Permission mode: Interactive']);
});

it('keeps the chosen mode when a failed first message is left, reopened and sent again', async () => {
  await startApp();
  const view = await openNewSession();
  press('composer-chip-model');
  press('composer-sheet-model-perm-row');
  press('composer-sheet-perm-mode-acceptEdits');
  write('Remove the old logs');
  daemon.dropNextPrompt = true;
  await send();
  view.unmount();

  await openNewSession();
  expect(shownMode()).toBe('Permission mode: Auto-edits');
  await send();
  expect(daemon.sessions.size).toBe(1);
  expect(ranWith()).toEqual(['Permission mode: Auto-edits']);
});

it('moves the session of a failed first message to the mode now on screen', async () => {
  await startApp();
  daemon.defaultMode = 'yolo';
  const view = await openNewSession();
  write('Remove the old logs');
  daemon.dropNextPrompt = true;
  await send();
  view.unmount();

  daemon.defaultMode = 'default';
  await openNewSession();
  await send();
  expect(daemon.sessions.size).toBe(1);
  expect(ranWith()).toEqual(['Permission mode: Interactive']);
});

it.each([
  ['shown from the default', false],
  ['switched off', true],
])('runs with plan mode as %s', async (_name, switchedOff) => {
  daemon.defaultPlanMode = 'true';
  await startApp();
  await openNewSession();
  if (switchedOff) {
    press('composer-chip-model');
    press('composer-sheet-model-plan-row');
  }
  write('Plan the beds');
  await send();
  expect(daemon.ran).toMatchObject([{ plan: !switchedOff }]);
});

it.each([
  { name: 'as it was, also after another worker', change: () => {}, sessions: 1, ran: 1 },
  {
    name: 'typed anew',
    change: () => {
      write('');
      write('Remove the old logs');
    },
    sessions: 2,
    ran: 2,
  },
  { name: 'after its session was deleted', change: () => daemon.forgetSessions(), sessions: 1, ran: 2 },
])('sends a first message whose answer was lost again $name', async ({ change, sessions, ran }) => {
  await startApp();
  await openNewSession();
  write('Remove the old logs');
  daemon.loseNextAnswer = true;
  await send();
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith('Not confirmed', expect.any(String));
  for (const activeId of ['attic', 'studio']) await act(async () => useServersStore.setState({ activeId }));
  change();
  await send();
  expect(daemon.sessions.size).toBe(sessions);
  expect(daemon.ran).toHaveLength(ran);
  expect(screen.getByTestId('composer-input')).toHaveValue('');
});

it('keeps the session of a first message that never went in for another message', async () => {
  await startApp();
  await openNewSession();
  write('Remove the old logs');
  daemon.dropNextPrompt = true;
  await send();
  write('');
  write('Water the beds');
  await send();
  expect(daemon.sessions.size).toBe(1);
  expect(daemon.ran).toHaveLength(1);
});

it('reports no failure for a first message that went in while the worker was switched', async () => {
  await startApp();
  await openNewSession();
  daemon.onPrompt = () => ['attic', 'studio'].forEach((activeId) => useServersStore.setState({ activeId }));
  write('Remove the old logs');
  await send();
  expect(Alert.alert).not.toHaveBeenCalled();
  expect(screen.getByTestId('composer-input')).toHaveValue('');
  expect(useDraftSessionStore.getState().sessions).toEqual({});
});
