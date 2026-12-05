import type { ConnStatus } from '../ui/chips';

export const STATUS_COPY: Record<ConnStatus, string> = {
  connected: 'Connected',
  connecting: 'Connecting…',
  unreachable: 'Offline',
  'needs-repair': 'Re-pair needed',
};

export function statusTone(t: { green: string; red: string; amber: string }, status: ConnStatus): string {
  return status === 'connected' ? t.green : status === 'unreachable' ? t.red : t.amber;
}
