import { useContext } from 'react';
import { cn } from '@/lib/utils';
import { FindContext } from './find-in-chat-store';
import { matchPreview } from './match-preview';

export function FindResults({ root, onChoose }: { root: Element | null; onChoose: (index: number) => void }) {
  const useFind = useContext(FindContext);
  const { matches, activeIndex, query } = useFind();
  const start = Math.max(0, activeIndex - 3);
  return (
    <div
      data-testid="chat-find-results"
      className="absolute inset-x-0 top-full z-30 max-h-52 overflow-auto rounded-b-md border bg-popover shadow-mf-pop"
    >
      {matches.slice(start, start + 7).map((match, i) => {
        const { author, time, before, hit, after } = matchPreview(match, query, root);
        const index = start + i;
        return (
          <button
            type="button"
            key={index}
            data-testid={'chat-find-result-' + index}
            aria-current={index === activeIndex}
            onClick={() => onChoose(index)}
            className="flex w-full items-center gap-2 px-3 py-1 text-left text-sm hover:bg-accent focus-visible:focus-line-inset aria-current:bg-accent"
          >
            <span className="shrink-0 text-muted-foreground">{author}</span>
            <span className="min-w-0 flex-1 truncate">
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
            </span>
            <span className="shrink-0 text-muted-foreground">{time}</span>
          </button>
        );
      })}
    </div>
  );
}
