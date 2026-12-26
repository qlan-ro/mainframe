/** A short list of what a chat takes along or leaves behind. A long one is folded into its count. */
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

type Listing<T> = { total: number; items: T[] };

export const ITEM = 'text-xs font-medium text-muted-foreground';
const SHORT = 3;

/** One line that opens what it stands for. */
export function Fold({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <Collapsible retain={false} className="min-w-0">
      <CollapsibleTrigger
        data-testid={testId}
        className={`${ITEM} group/fold flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:focus-line`}
      >
        {title}
        <ChevronRight className="size-3 group-data-[state=open]/fold:rotate-90" aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1 max-h-48 overflow-auto rounded-md border border-border p-2">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function Section<T>({
  title,
  list,
  render,
}: {
  title: string;
  list: Listing<T>;
  render: (item: T) => ReactNode;
}) {
  if (!list.total) return null;
  const more = list.total - list.items.length;
  const summary = `${title} · ${list.total}`;
  const rows = (
    <ul className="flex min-w-0 flex-col gap-0.5 font-mono text-xs">
      {list.items.map((item, i) => (
        <li key={i} className="wrap-anywhere">
          {render(item)}
        </li>
      ))}
      {more > 0 && <li className="font-sans text-muted-foreground">and {more} more</li>}
    </ul>
  );
  if (list.total > SHORT)
    return (
      <Fold title={summary} testId={'hand-off-list-' + title.toLowerCase().replace(/ /g, '-')}>
        {rows}
      </Fold>
    );
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h4 className={ITEM}>{summary}</h4>
      {rows}
    </section>
  );
}
