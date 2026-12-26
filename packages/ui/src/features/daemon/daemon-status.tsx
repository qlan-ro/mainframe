/** Leaf presenters for daemon entries: what each status is called, and the local/remote glyph. */
import { MonitorIcon, ServerIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type DaemonStatus = 'connected' | 'connecting' | 'unreachable' | 'needs-repair';

export const DAEMON_STATUS: Record<DaemonStatus, { label: string; word: string }> = {
  connected: { label: 'Connected', word: 'Connected' },
  connecting: { label: 'Connecting…', word: 'Connecting…' },
  unreachable: { label: 'Unreachable', word: 'Offline' },
  'needs-repair': { label: 'Re-pair needed', word: 'Pairing expired' },
};

/** Local reads as "this machine" (`Monitor`), remote as a server. */
export function DaemonGlyph({ kind, className }: { kind: 'local' | 'remote'; className?: string }) {
  const Icon = kind === 'local' ? MonitorIcon : ServerIcon;
  return <Icon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', className)} />;
}
