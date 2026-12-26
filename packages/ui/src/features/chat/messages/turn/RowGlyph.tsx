import { Spinner as SharedSpinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { STATUS_ICONS, type RowIcon, type RowStatus } from './tool-icons';

export function Spinner({ className }: { className?: string }) {
  return <SharedSpinner aria-hidden role="presentation" className={cn('size-3.5 shrink-0 text-live', className)} />;
}

export function RowGlyph({ icon: Icon, status }: { icon: RowIcon; status: RowStatus }) {
  const Shown =
    status === 'awaiting-approval' || status === 'running' || status === 'success' || status === 'denied'
      ? Icon
      : STATUS_ICONS[status];
  return <Shown aria-hidden className="shrink-0" />;
}
