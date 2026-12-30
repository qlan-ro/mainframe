import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import type { ConnectionState } from './useConnectionState';

export interface ConnectionStatus {
  state: ConnectionState;
  daemonStatus: string;
}

const ConnectionStatusContext = createContext<ConnectionStatus | null>(null);

const ReconnectPhase = createContext<'online' | 'retrying' | 'offline'>('online');

export function ConnectionStatusProvider({ value, children }: { value: ConnectionStatus; children: ReactNode }) {
  const phase = useOutage(value.state === 'disconnected');
  return (
    <ConnectionStatusContext.Provider value={value}>
      <ReconnectPhase.Provider value={phase}>{children}</ReconnectPhase.Provider>
    </ConnectionStatusContext.Provider>
  );
}

export function useConnectionStatus(): ConnectionStatus {
  const ctx = useContext(ConnectionStatusContext);
  if (!ctx) throw new Error('useConnectionStatus must be used within ConnectionStatusProvider');
  return ctx;
}

/** False while the daemon is out of reach. True where nothing watches the connection. */
export function useIsConnected(): boolean {
  const ctx = useContext(ConnectionStatusContext);
  return ctx == null || ctx.state === 'connected';
}

export function useReconnectPhase() {
  return useContext(ReconnectPhase);
}

function useOutage(lost: boolean) {
  const worker = useSyncExternalStore(subscribeActiveDaemon, () => getActiveDaemon().id);
  const [offline, setOffline] = useState<string | null>(null);
  if (!lost && offline) setOffline(null);
  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => setOffline(worker), 10000);
    return () => clearTimeout(timer);
  }, [lost, worker]);
  return !lost ? 'online' : offline === worker ? 'offline' : 'retrying';
}
