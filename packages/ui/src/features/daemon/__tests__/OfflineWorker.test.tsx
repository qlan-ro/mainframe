import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import type { ConnectionState } from '@/app/useConnectionState';
import { TranscriptCoverProvider } from '@/features/chat/thread/transcript-cover';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { ActiveDaemonProvider } from '../active-daemon-context';
import { OfflineWorker } from '../OfflineWorker';
import { useDaemonRegistry } from '../use-daemon-registry';

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:4100',
  token: null,
};
const STUDIO: DaemonTarget = { ...LOCAL, id: 'studio', kind: 'remote', label: 'Studio', baseUrl: 'https://a.example' };

/** What knows this Mac's port, in the window around the session. */
function Registry() {
  useDaemonRegistry();
  return null;
}

const view = (state: ConnectionState, onPage = false) => (
  <ActiveDaemonProvider>
    <DaemonPortProvider port={4100}>
      <ConnectionStatusProvider value={{ state, daemonStatus: 'ok' }}>
        <Registry />
        <TranscriptCoverProvider page={null} shown={onPage}>
          <OfflineWorker>
            <button>Send</button>
          </OfflineWorker>
        </TranscriptCoverProvider>
      </ConnectionStatusProvider>
    </DaemonPortProvider>
  </ActiveDaemonProvider>
);
const usable = () => screen.getByText('Send').closest('[inert]') === null;

beforeEach(() => {
  setHostForTesting(new FakeHostBridge());
  setActiveDaemon(LOCAL);
});
afterEach(() => {
  setActiveDaemon(LOCAL);
  resetHostForTesting();
});

it('covers the session while its worker is lost, and goes to This Mac from there', async () => {
  const { rerender } = render(view('connected'));
  act(() => setActiveDaemon(STUDIO));
  rerender(view('connecting'));
  expect(usable()).toBe(true);
  rerender(view('disconnected'));
  expect(screen.getByTestId('daemon-unreachable')).toHaveTextContent(
    'Studio is offlineThis session stays there and opens again when Studio is back.Switch to This Mac',
  );
  expect(usable()).toBe(false);
  fireEvent.click(screen.getByTestId('daemon-unreachable-switchlocal'));
  await waitFor(() => expect(getActiveDaemon()).toEqual(LOCAL));
});

it('leaves an overview page readable and only says its messages won’t send', () => {
  setActiveDaemon(STUDIO);
  render(view('disconnected', true));
  expect(usable()).toBe(true);
  expect(screen.queryByTestId('daemon-unreachable')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('Studio is offline.');
  expect(screen.getByTestId('daemon-unreachable-switchlocal')).toBeVisible();
});

it('leaves a lost local worker to the app’s own reconnect screen', () => {
  render(view('disconnected'));
  expect(usable()).toBe(true);
  expect(screen.queryByTestId('daemon-unreachable')).toBeNull();
});
