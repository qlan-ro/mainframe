import { Spinner } from '@/components/ui/spinner';

/** The small blue spinner that marks running work. */
export function ActivitySpinner() {
  return <Spinner aria-hidden role="presentation" className="size-3 shrink-0 text-live" />;
}
