import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { GENERAL_DEFAULTS } from '@qlan-ro/mainframe-types';
import { useServersStore, type ServerStatus } from '../../../store/servers';
import { PushGroup } from '../PushGroup';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react');
  return { useFocusEffect: (run: () => void) => useEffect(run, [run]) };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => `token-${key}`,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('react-native-reanimated', () => ({
  default: { View: () => null },
  useSharedValue: (value: number) => ({ value }),
  useAnimatedStyle: () => ({}),
  withTiming: (value: number) => value,
}));
vi.mock('../../../lib/daemon-client', () => ({ daemonClient: { markAuthRejected() {} } }));

type Stored = typeof GENERAL_DEFAULTS;
let workers: Record<string, Stored>;
let down: 'GET' | 'PUT' | undefined;
let writes: unknown[];
/** Set to make the worker answer a read only when it is called. */
let held: Promise<void> | undefined;

const merge = (stored: Stored, patch: Partial<Stored['notifications']> = {}) => {
  const { chat, permission, other } = stored.notifications;
  stored.notifications = {
    chat: { ...chat, ...patch.chat },
    permission: { ...permission, ...patch.permission },
    other,
  };
};

async function worker(url: string, init: { method?: string; body?: string } = {}) {
  const method = init.method ?? 'GET';
  const { hostname, pathname } = new URL(url);
  expect(pathname).toBe('/api/settings/general');
  const stored = workers[hostname]!;
  if (down === method) throw new TypeError('Network request failed');
  let data: unknown;
  if (method === 'PUT') {
    const { notifications } = JSON.parse(init.body!);
    writes.push([hostname, notifications]);
    merge(stored, notifications);
  } else {
    data = structuredClone(stored);
    await held;
  }
  const body = JSON.stringify({ success: true, data });
  return { ok: true, status: 200, url, json: async () => JSON.parse(body), text: async () => body };
}

const setStatus = (status: ServerStatus) => act(() => void useServersStore.getState().setStatus('north', status));
const push = (name: string) => screen.getByRole('switch', { name });
const NAMES = [
  'Tool request',
  'User question',
  'Plan approval',
  'Task complete',
  'Session error',
  'When Claude asks for your attention',
];

beforeEach(() => {
  workers = {
    'north.example': structuredClone(GENERAL_DEFAULTS),
    'south.example': structuredClone(GENERAL_DEFAULTS),
  };
  merge(workers['north.example']!, { permission: { toolRequest: true, userQuestion: false, planApproval: true } });
  down = undefined;
  held = undefined;
  writes = [];
  vi.stubGlobal('fetch', worker);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  useServersStore.setState({
    servers: ['north', 'south'].map((id) => ({ id, label: id, host: `https://${id}.example`, pairedAt: 1 })),
    activeId: 'north',
    disconnected: [],
    status: { north: 'connected', south: 'connected' },
  });
});

it('shows what the active worker pushes and saves only the choice that changed', async () => {
  render(<PushGroup />);
  expect(screen.getByText('Loading…')).toBeVisible();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(await screen.findByRole('switch', { name: 'User question' })).not.toBeChecked();
  expect(screen.getAllByRole('switch').map((control) => control.getAttribute('aria-label'))).toEqual(NAMES);
  for (const name of NAMES) {
    const on = push(name).getAttribute('aria-checked') === 'true';
    fireEvent.click(push(name));
    expect(push(name)).toHaveAttribute('aria-checked', String(!on));
    expect(push(name)).toBeDisabled();
    await waitFor(() => expect(push(name)).toBeEnabled());
  }
  expect(writes).toEqual([
    ['north.example', { permission: { toolRequest: false } }],
    ['north.example', { permission: { userQuestion: true } }],
    ['north.example', { permission: { planApproval: false } }],
    ['north.example', { chat: { taskComplete: false } }],
    ['north.example', { chat: { sessionError: false } }],
    ['north.example', { chat: { attentionRequest: false } }],
  ]);
});

it('reads the other worker’s choices after a switch', async () => {
  render(<PushGroup />);
  expect(await screen.findByRole('switch', { name: 'User question' })).not.toBeChecked();
  act(() => void useServersStore.setState({ activeId: 'south' }));
  expect(screen.getByText('Loading…')).toBeVisible();
  expect(await screen.findByRole('switch', { name: 'User question' })).toBeChecked();
  fireEvent.click(push('Tool request'));
  await waitFor(() => expect(writes).toEqual([['south.example', { permission: { toolRequest: false } }]]));
});

it('offers another try when the choices could not be read', async () => {
  down = 'GET';
  render(<PushGroup />);
  expect(await screen.findByText('Couldn’t load these settings.')).toBeVisible();
  expect(screen.queryByRole('switch')).toBeNull();
  down = undefined;
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('switch', { name: 'User question' })).not.toBeChecked();
  expect(screen.queryByText('Couldn’t load these settings.')).toBeNull();
});

it('puts a choice back and says so when it could not be saved', async () => {
  render(<PushGroup />);
  await screen.findByRole('switch', { name: 'Tool request' });
  down = 'PUT';
  fireEvent.click(push('Tool request'));
  expect(await screen.findByText('Couldn’t save “Tool request”. Try again.')).toBeVisible();
  expect(push('Tool request')).toBeChecked();
  down = undefined;
  fireEvent.click(push('Tool request'));
  await waitFor(() => expect(push('Tool request')).toBeEnabled());
  expect(push('Tool request')).not.toBeChecked();
  expect(screen.queryByText(/Couldn’t save/)).toBeNull();
});

it('locks the choices while the worker is offline and reads them again once it is back', async () => {
  setStatus('unreachable');
  render(<PushGroup />);
  expect(screen.getByText('Connect to north to change these.')).toBeVisible();
  expect(screen.queryByRole('switch')).toBeNull();
  setStatus('connected');
  await screen.findByRole('switch', { name: 'Tool request' });
  setStatus('unreachable');
  expect(push('Tool request')).toBeDisabled();
  expect(screen.getByText('Connect to north to change these.')).toBeVisible();
  // Changed on the computer meanwhile.
  merge(workers['north.example']!, { permission: { toolRequest: false, userQuestion: true, planApproval: true } });
  setStatus('connected');
  await waitFor(() => expect(push('Tool request')).not.toBeChecked());
  expect(push('User question')).toBeChecked();
  expect(push('Tool request')).toBeEnabled();
});

it('keeps a saved choice when a read from before it answers late', async () => {
  render(<PushGroup />);
  await screen.findByRole('switch', { name: 'Tool request' });
  let answer!: () => void;
  held = new Promise((resolve) => (answer = resolve));
  setStatus('connecting');
  setStatus('connected');
  await act(async () => {});
  fireEvent.click(push('Tool request'));
  await waitFor(() => expect(push('Tool request')).toBeEnabled());
  await act(async () => answer());
  expect(push('Tool request')).not.toBeChecked();
});
