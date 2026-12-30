import { Spinner } from '@/components/ui/spinner';

/** The small grey wheel that marks running work. */
export function ActivitySpinner() {
  return <Spinner aria-hidden role="presentation" className="size-3 shrink-0 text-muted-foreground" />;
}
