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

export function RowGlyph({ icon: Icon, status }: { icon: RowIcon; status: RowStatus }) {
  const Shown =
    status === 'awaiting-approval' || status === 'running' || status === 'success' || status === 'denied'
      ? Icon
      : STATUS_ICONS[status];
  return <Shown aria-hidden className="shrink-0" />;
}
