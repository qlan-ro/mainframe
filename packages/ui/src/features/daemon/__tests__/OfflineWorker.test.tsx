import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
          <OfflineWorker key={String(onPage)} />
        </TranscriptCoverProvider>
      </ConnectionStatusProvider>
    </DaemonPortProvider>
  </ActiveDaemonProvider>
);

beforeEach(() => {
  setHostForTesting(new FakeHostBridge());
  setActiveDaemon(LOCAL);
});
afterEach(() => {
  setActiveDaemon(LOCAL);
  resetHostForTesting();
});

it.each([LOCAL, STUDIO])('warns only after ten seconds offline on $label', async (target) => {
  vi.useFakeTimers();
  try {
    setActiveDaemon(target);
    const { rerender } = render(view('disconnected'));
    act(() => vi.advanceTimersByTime(9999));
    expect(screen.queryByRole('status')).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('status')).toHaveTextContent(
      target.kind === 'local' ? 'Reconnecting…' : 'Studio is offline. Sending is off.',
    );
    rerender(view('disconnected', true));
    expect(screen.getByRole('status')).toHaveTextContent(target.kind === 'local' ? /send when/i : /sending is off/i);
    if (target.kind === 'remote') {
      vi.useRealTimers();
      fireEvent.click(screen.getByTestId('daemon-unreachable-switchlocal'));
      await waitFor(() => expect(getActiveDaemon()).toEqual(LOCAL));
    }
    rerender(view('connected'));
    expect(screen.queryByRole('status')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
