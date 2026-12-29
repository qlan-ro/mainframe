/** The matches around the one in hand, above the phone's own find field while the person types. */
import { useEffect, useMemo, useRef } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { useAgentName } from '@/features/chat/find/FindResults';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { matchPreviews } from '@/features/chat/find/match-preview';
import { cn } from '@/lib/utils';

const AROUND = 3;
/** A longer lead would push the match off a phone's line. */
const LEAD = 24;

function leadIn(before: string): string {
  if (before.length <= LEAD) return before;
  const end = before.slice(-LEAD);
  return end.slice(end.indexOf(' ') + 1);
}

/** The day of an older message; one from today keeps its time. */
function dayOf(timestamp: string | undefined): string | undefined {
  const at = new Date(timestamp ?? NaN);
  if (Number.isNaN(at.getTime()) || at.toDateString() === new Date().toDateString()) return undefined;
  return at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function EmbedFindResults({ onChoose }: { onChoose: (index: number) => void }) {
  const { matches, activeIndex, query, loaded } = useFindInChatStore();
  const agent = useAgentName(loaded);
  const previewOf = useMemo(
    () => matchPreviews(query, document.querySelector('[data-mf-chat-thread]'), loaded, agent),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- new matches come with a changed page
    [query, loaded, matches, agent],
  );
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => active.current?.scrollIntoView({ block: 'center' }), [matches, activeIndex]);
  const start = Math.max(0, activeIndex - AROUND);
  return (
    <div
      role="group"
      aria-label="Matches"
      data-testid="embed-find-results"
      className="fixed inset-x-0 bottom-0 z-30 max-h-42 overflow-y-auto border-t bg-background px-1"
    >
      {matches.slice(start, activeIndex + AROUND + 1).map((match, i) => {
        const { author, time, before, hit, after, code } = previewOf(match);
        const index = start + i;
        const current = index === activeIndex;
        return (
          <button
            type="button"
            key={index}
            ref={current ? active : undefined}
            data-testid={`embed-find-result-${index}`}
            aria-current={current}
            onClick={() => onChoose(index)}
            className="flex h-14 w-full flex-col justify-center rounded-lg px-3 text-left focus-visible:focus-line-inset aria-current:bg-accent"
          >
            <span className="flex w-full justify-between gap-2 text-sm text-muted-foreground">
              {author}
              <span className="shrink-0 tabular-nums">{dayOf(match.timestamp) ?? time}</span>
            </span>
            <FadeLabel className={cn('w-full text-base', code && 'mf-tr-mono')}>
              {leadIn(before)}
              {hit && (
                <mark className={cn('text-foreground', current ? 'bg-(--mf-find-active)' : 'bg-(--mf-find-tint)')}>
                  {hit}
                </mark>
              )}
              {after}
            </FadeLabel>
          </button>
        );
      })}
    </div>
  );
}
