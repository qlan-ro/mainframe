import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { STATUS_ICONS, type RowIcon, type RowStatus } from './tool-icons';

export function Spinner({ className }: { className?: string }) {
  return (
    <Loader2
      aria-hidden
      className={cn('size-3.5 shrink-0 animate-spin text-live motion-reduce:animate-none', className)}
    />
  );
}

/**
 * A finished or denied step shows what it was; any other state shows itself, in its line's tone (`TraceLine`'s
 * status). One waiting on an approval runs.
 */
export function RowGlyph({ icon: Icon, status }: { icon: RowIcon; status: RowStatus }) {
  if (status === 'running' || status === 'awaiting-approval') return <Spinner className="size-4" />;
  const Shown = status === 'success' || status === 'denied' ? Icon : STATUS_ICONS[status];
  return <Shown aria-hidden className="shrink-0" />;
}
