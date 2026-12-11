import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { getAcpFacadeClient, resetAcpFacadeClients } from '../acp-clients';
import { getActiveDaemon, setActiveDaemon, subscribeActiveDaemon, updateActiveDaemonToken } from '../active-daemon';
import { daemonScopedKey } from '../daemon-scoped-storage';
import { useDaemonIsLocal } from '../use-daemon-is-local';

const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'Local',
  baseUrl: 'http://127.0.0.1:31500',
  token: null,
};
const STUDIO: DaemonTarget = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.example.com',
  token: 'old',
};

beforeEach(() => setActiveDaemon(LOCAL));

it('tells subscribers about each switch and re-pair until they unsubscribe', () => {
  const seen: DaemonTarget[] = [];
  const unsubscribe = subscribeActiveDaemon((target) => seen.push(target));
  setActiveDaemon(STUDIO);
  updateActiveDaemonToken('studio', 'new');
  expect(getActiveDaemon()).toEqual({ ...STUDIO, token: 'new' });

  // Another daemon's re-pair leaves the active one alone.
  updateActiveDaemonToken('laptop', 'other');
  expect(getActiveDaemon()).toEqual({ ...STUDIO, token: 'new' });

  unsubscribe();
  setActiveDaemon(LOCAL);
  expect(seen).toEqual([STUDIO, { ...STUDIO, token: 'new' }]);
});

it('keeps storage keys and ACP clients apart per daemon', () => {
  resetAcpFacadeClients();
  const onLocal = getAcpFacadeClient('claude');
  expect(getAcpFacadeClient('claude')).toBe(onLocal);
  expect(daemonScopedKey('mf:last-session')).toBe('mf:last-session::local');

  setActiveDaemon(STUDIO);
  const onStudio = getAcpFacadeClient('claude');
  expect(onStudio).not.toBe(onLocal);
  expect(daemonScopedKey('mf:last-session')).toBe('mf:last-session::studio');

  setActiveDaemon({ ...STUDIO, id: 'laptop' });
  expect(getAcpFacadeClient('claude')).not.toBe(onStudio);

  setActiveDaemon(LOCAL);
  expect(getAcpFacadeClient('claude')).toBe(onLocal);
});

it('useDaemonIsLocal follows a switch from the local daemon to a remote one', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <ActiveDaemonProvider>{children}</ActiveDaemonProvider>;
  const { result } = renderHook(useDaemonIsLocal, { wrapper });
  expect(result.current).toBe(true);
  act(() => setActiveDaemon(STUDIO));
  expect(result.current).toBe(false);
});
