import { useServersStore } from '../../store/servers';
import type { ConnStatus } from '../ui/chips';

export const STATUS_COPY: Record<ConnStatus, string> = {
  connected: 'Connected',
  connecting: 'Connecting…',
  unreachable: 'Offline',
  'needs-repair': 'Re-pair needed',
  disconnected: 'Disconnected',
};

type Tones = { green: string; red: string; amber: string; text3: string };

export function statusTone(t: Tones, status: ConnStatus): string {
  if (status === 'disconnected') return t.text3;
  return status === 'connected' ? t.green : status === 'unreachable' ? t.red : t.amber;
}

/** Reads one server's status, with the person's own Disconnect ahead of what the connection reports. */
export function useServerStatus(): (id: string) => ConnStatus {
  const status = useServersStore((s) => s.status);
  const disconnected = useServersStore((s) => s.disconnected);
  return (id) => (disconnected.includes(id) ? 'disconnected' : (status[id] ?? 'connecting'));
}
