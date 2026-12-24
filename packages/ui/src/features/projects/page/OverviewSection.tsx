import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useDelayedVisible } from '@/lib/use-delayed-visible';
import { FadeLabel } from '@/components/ui/fade-label';

export const FIRST_ROWS = 5;

/** The scrolling page over a conversation, its column on the edges of the message box below. */
export function OverviewPage({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      data-testid={testId}
      className="@container/overview size-full scroll-fade-y overflow-auto"
    >
      <div className="mx-auto w-[calc(100%-0.5rem)] max-w-(--mf-transcript-width) divide-y divide-border px-5 pt-3 pb-8">
        {children}
      </div>
    </section>
  );
}

interface SectionProps {
  title: string;
  testId: string;
  /** A short count or fact beside the title. */
  detail?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}

export function OverviewSection({ title, testId, detail, action, children }: SectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid={testId} className="py-4">
      <header className="mb-1 flex min-h-7 items-center gap-2">
        <h2 id={id} className="flex min-w-0 text-title font-semibold">
          <FadeLabel>{title}</FadeLabel>
        </h2>
        {detail != null && <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{detail}</span>}
        {action != null && <span className="-mr-2 ml-auto flex shrink-0 items-center gap-1">{action}</span>}
      </header>
      {children}
    </section>
  );
}

interface SectionLinkProps {
  testId: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** A link in a section's heading, to the full view of what it lists or to what adds to it. */
export function SectionLink({ testId, disabled, onClick, children }: SectionLinkProps) {
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={disabled}
      data-testid={testId}
      className="border-0 text-meta text-ink-secondary"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

interface ListProps<T> {
  label: string;
  testId: string;
  items: readonly T[];
  /** A change of this key unfolds the list, so a row just added at its end shows. */
  unfoldOn?: string;
  /** For rows without an icon, so "Show all" starts where their text does. */
  plain?: boolean;
  children: (item: T) => ReactNode;
}

/** Five rows, then "Show all". */
export function OverviewList<T>({ label, testId, items, unfoldOn, plain, children }: ListProps<T>) {
  const [folded, setFolded] = useState<{ at?: string } | null>({ at: unfoldOn });
  const all = folded === null || folded.at !== unfoldOn;
  const setAll = (next: boolean) => setFolded(next ? null : { at: unfoldOn });
  if (!items.length) return null;
  const Chevron = all ? ChevronUp : ChevronDown;
  return (
    <>
      <ul aria-label={label}>{(all ? items : items.slice(0, FIRST_ROWS)).map(children)}</ul>
      {items.length > FIRST_ROWS && (
        <button
          type="button"
          data-testid={`${testId}-show-all`}
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="-mx-2 flex h-7.5 w-[calc(100%+1rem)] items-center gap-2.5 rounded-[7px] px-2 text-left text-body text-muted-foreground hover:bg-sidebar-accent focus-visible:focus-line-inset"
        >
          <span aria-hidden className={cn('flex w-4 shrink-0 justify-center', plain && 'order-last')}>
            <Chevron className="size-3" />
          </span>
          {all ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}

export function OverviewNote({ children }: { children: ReactNode }) {
  return <p className="flex min-h-7.5 items-center text-body text-muted-foreground">{children}</p>;
}

export function OverviewError({ testId, retry, children }: { testId: string; retry: () => void; children: ReactNode }) {
  return (
    <div className="flex min-h-7.5 flex-wrap items-center gap-x-2">
      <p role="alert" className="text-body text-fail">
        {children}
      </p>
      <Button variant="link" size="xs" className="px-0" data-testid={testId} onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

const WIDTHS = ['w-3/5', 'w-2/5', 'w-1/2'];

/** Stands in for the first rows, once a load takes long enough to notice. */
export function OverviewLoading({ label }: { label: string }) {
  const visible = useDelayedVisible(true);
  return (
    <div role="status" aria-label={label}>
      {WIDTHS.map((width) => (
        <div key={width} className="flex h-7.5 items-center gap-2.5">
          {visible && <Skeleton className="size-4 rounded-sm" />}
          {visible && <Skeleton className={`h-3 ${width}`} />}
        </div>
      ))}
    </div>
  );
}
