/** The console of a running launch after connecting and reconnecting, over the real socket, stores and a fake worker. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', async (original) => ({ ...(await original<object>()), Play: () => null }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => 'pairing' }));
vi.mock('expo/fetch', () => ({}));
vi.mock('../../../lib/push-registration', () => ({ keepPushRegistered: () => () => {} }));

import { useAppInit } from '../../../hooks/useAppInit';
import { FakeWorker, pairWith } from '../../../lib/__tests__/fake-worker';
import { useSandboxStore } from '../../../store/sandbox';
import { ConsolePage } from '../ConsolePage';
import { useLaunchConfigs } from '../useLaunch';

let worker: FakeWorker;

function Console() {
  const { scope } = useLaunchConfigs('garden', undefined);
  return scope ? <ConsolePage scope={scope} configName="setup" /> : null;
}
function App({ console: open = true }: { console?: boolean }) {
  useAppInit();
  return open ? <Console /> : null;
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
const input = () => screen.queryByTestId('terminal-input');
/** Whether something can be typed, and what stands above the field. */
const shown = () => ({
  open: input() !== null && !input()!.hasAttribute('readonly'),
  text: screen.queryByTestId('console-page-list')?.textContent ?? '',
});
async function reconnect(meanwhile: () => void) {
  worker.online = false;
  act(() => worker.dropSockets());
  await settle();
  expect(shown().open).toBe(false);
  meanwhile();
  worker.online = true;
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 700)));
  await settle();
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  useSandboxStore.setState(useSandboxStore.getInitialState(), true);
  worker = new FakeWorker('studio');
  pairWith(worker);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('shows a question asked before the phone connected, then takes the answer', async () => {
  worker.start('setup', 'run-1');
  worker.print('setup', 'Setting up\n', 'Overwrite? ');
  render(<App />);
  await settle();
  expect(shown()).toEqual({ open: true, text: 'Setting upOverwrite? ' });
  fireEvent.change(input()!, { target: { value: 'yes' } });
  fireEvent.keyDown(input()!, { key: 'Enter' });
  await settle();
  expect(worker.typed).toEqual(['run-1: yes\r']);
});

it('keeps the field closed until the output is there', async () => {
  worker.start('setup', 'run-1');
  worker.print('setup', 'Overwrite? ');
  render(<App console={false} />);
  await settle();
  const release = worker.hold('GET /api/projects/garden/launch/status');
  cleanup();
  render(<App />);
  await settle();
  expect(shown().open).toBe(false);
  release();
  await settle();
  expect(shown()).toEqual({ open: true, text: 'Overwrite? ' });
});

it('fills the gap a lost connection left, without doubling what was there', async () => {
  render(<App />);
  await settle();
  act(() => worker.start('setup', 'run-1'));
  act(() => worker.print('setup', 'one\n', 'two\n'));
  await settle();
  expect(shown()).toEqual({ open: true, text: 'onetwo' });
  await reconnect(() => worker.print('setup', 'three\n', 'Overwrite? '));
  expect(shown()).toEqual({ open: true, text: 'onetwothreeOverwrite? ' });
  act(() => worker.print('setup', 'n\n'));
  expect(shown().text).toBe('onetwothreeOverwrite? n');
});

it('shows only the new run when the launch started again while the phone was away', async () => {
  worker.start('setup', 'run-1');
  worker.print('setup', 'old\n', 'Name? ');
  render(<App />);
  await settle();
  await reconnect(() => {
    worker.start('setup', 'run-2');
    worker.print('setup', 'new\n', 'Name? ');
  });
  expect(shown()).toEqual({ open: true, text: 'newName? ' });
  fireEvent.change(input()!, { target: { value: 'Ada' } });
  fireEvent.keyDown(input()!, { key: 'Enter' });
  await settle();
  expect(worker.typed).toEqual(['run-2: Ada\r']);
});

it('counts equal output once when the worker’s copy overtakes the socket', async () => {
  worker.start('setup', 'run-1');
  render(<App />);
  await settle();
  const attach = worker.hold('GET /api/projects/garden/launch/setup/terminal');
  await reconnect(() => {});
  worker.late = [];
  act(() => worker.print('setup', '.', '.'));
  attach();
  await settle();
  expect(shown().open).toBe(false);
  act(() => worker.deliverLate());
  await settle();
  act(() => worker.print('setup', '.', 'more'));
  expect(shown()).toEqual({ open: true, text: '...more' });
});

it('shows what a launch printed that ended while the phone was away', async () => {
  worker.start('setup', 'run-1');
  render(<App />);
  await settle();
  await reconnect(() => {
    worker.print('setup', 'Port 3000 is in use\n');
    worker.setLaunch('setup', 'failed');
  });
  expect(shown()).toEqual({ open: false, text: 'Port 3000 is in use' });
});

it('keeps the field closed when the output can’t be read, until a retry reads it', async () => {
  worker.start('setup', 'run-1');
  worker.print('setup', 'Overwrite? ');
  render(<App />);
  await settle();
  await reconnect(() => (worker.refusal = 'Not now.'));
  expect(input()).toBeNull();
  worker.refusal = undefined;
  fireEvent.click(screen.getByText('Input unavailable. Retry'));
  await settle();
  expect(shown()).toEqual({ open: true, text: 'Overwrite? ' });
});
