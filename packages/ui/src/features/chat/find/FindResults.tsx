import { FadeLabel } from '@/components/ui/fade-label';
import { useContext, useMemo } from 'react';
import { cn } from '@/lib/utils';
import { FindContext } from './find-in-chat-store';
import { matchPreviews } from './match-preview';

export function FindResults({ root, onChoose }: { root: Element | null; onChoose: (index: number) => void }) {
  const useFind = useContext(FindContext);
  const { matches, activeIndex, query, loaded } = useFind();
  // Read again when a search answers, not on every step through its matches.
  const previewOf = useMemo(
    () => matchPreviews(query, root, loaded),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- new matches come with a changed page
    [query, root, loaded, matches],
  );
  const start = Math.max(0, activeIndex - 3);
  return (
    <div
      data-testid="chat-find-results"
      className="absolute inset-x-0 top-full z-30 max-h-52 overflow-auto rounded-b-md border bg-popover shadow-mf-pop"
    >
      {matches.slice(start, start + 7).map((match, i, listed) => {
        const { author, time, before, hit, after } = previewOf(match);
        const index = start + i;
        // Said once for the matches of one message; a screen reader hears it on every row.
        const repeated = cn(listed[i - 1]?.messageId === match.messageId && 'sr-only');
        return (
          <button
            type="button"
            key={index}
            data-testid={'chat-find-result-' + index}
            aria-current={index === activeIndex}
            onClick={() => onChoose(index)}
            className="flex w-full items-center gap-2 px-3 py-1 text-left text-sm hover:bg-accent focus-visible:focus-line-inset aria-current:bg-accent"
          >
            <span className="w-11 shrink-0 text-meta text-muted-foreground">
              <span className={repeated}>{author}</span>
            </span>
            <FadeLabel className="flex-1">
              {before}
              {hit && (
                <mark
                  className={cn(
                    'text-foreground',
                    index === activeIndex ? 'bg-(--mf-find-active)' : 'bg-(--mf-find-tint)',
                  )}
                >
                  {hit}
                </mark>
              )}
              {after}
            </FadeLabel>
            {time && (
              <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                <span className={repeated}>{time}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
