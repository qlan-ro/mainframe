import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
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
      <div className="mx-auto flex w-[calc(100%-0.5rem)] max-w-(--mf-transcript-width) flex-col gap-5 px-5 pt-3 pb-8">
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
  /** Leads to the full view, right behind the title. */
  link?: ReactNode;
  /** Lies on pale amber, because something in it waits for the person. */
  waiting?: boolean;
  action?: ReactNode;
  children: ReactNode;
}

export function OverviewSection({ title, testId, detail, link, waiting, action, children }: SectionProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      data-testid={testId}
      className={cn(waiting && '-mx-3.5 rounded-2xl bg-warning-surface/55 px-3.5 pt-1 pb-1.5')}
    >
      <header className="mb-1 flex min-h-7 items-center gap-2">
        <h2 id={id} className="flex min-w-0 text-label font-medium text-muted-foreground">
          <FadeLabel>{title}</FadeLabel>
        </h2>
        {detail != null && <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{detail}</span>}
        {link}
        {action != null && <span className="-mr-2 ml-auto flex shrink-0 items-center">{action}</span>}
      </header>
      {children}
    </section>
  );
}

interface SectionLinkProps {
  testId: string;
  disabledReason?: string;
  onClick: () => void;
  children: ReactNode;
}

/** The blue link behind a section's title, to the full view of what it lists or to what adds to it. */
export function SectionLink({ testId, disabledReason, onClick, children }: SectionLinkProps) {
  return (
    <Button
      variant="link"
      size="xs"
      disabledReason={disabledReason}
      data-testid={testId}
      className="border-0 px-0 text-meta font-normal"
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
  /** How many rows show while folded. */
  first?: number;
  children: (item: T) => ReactNode;
}

/** The first rows, then "Show all". */
export function OverviewList<T>(props: ListProps<T>) {
  const { label, testId, items, unfoldOn, plain, first = FIRST_ROWS, children } = props;
  const [folded, setFolded] = useState<{ at?: string } | null>({ at: unfoldOn });
  const all = folded === null || folded.at !== unfoldOn;
  const setAll = (next: boolean) => setFolded(next ? null : { at: unfoldOn });
  if (!items.length) return null;
  const Chevron = all ? ChevronUp : ChevronDown;
  return (
    <>
      {(all || first > 0) && <ul aria-label={label}>{(all ? items : items.slice(0, first)).map(children)}</ul>}
      {items.length > first && (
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
