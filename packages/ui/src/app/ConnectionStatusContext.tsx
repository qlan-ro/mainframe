import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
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

/** The connection dropped, as opposed to one still being made. */
export function useConnectionLost(): boolean {
  return useContext(ConnectionStatusContext)?.state === 'disconnected';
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
  const [long, setLong] = useState(false);
  if (!lost && long) setLong(false);
  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => setLong(true), 10000);
    return () => clearTimeout(timer);
  }, [lost]);
  return !lost ? 'online' : long ? 'offline' : 'retrying';
}
