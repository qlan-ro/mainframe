import { useContext } from 'react';
import { FindContext, type FindMatch } from './find-in-chat-store';

function preview(match: FindMatch, query: string, root: Element | null) {
  const message = root?.querySelector<HTMLElement>('[data-message-id="' + CSS.escape(match.messageId) + '"]');
  const needle = query.toLowerCase();
  const time = message?.querySelector('time')?.textContent;
  let text = '';
  let start = 0;
  let remaining = match.occurrence ?? 0;
  for (const [index, part] of [...(message?.querySelectorAll<HTMLElement>('[data-text-part]') ?? [])].entries()) {
    if (!match.itemId && index !== match.partIndex) continue;
    if (
      match.itemId &&
      message?.dataset.testid !== 'chat-user-message' &&
      part.closest<HTMLElement>('[data-search-item-id]')?.dataset.searchItemId !== match.itemId
    )
      continue;
    const source = part.textContent ?? '';
    const lower = source.toLowerCase();
    let at = match.itemId ? lower.indexOf(needle) : match.charStart;
    while (at >= 0 && remaining > 0) {
      remaining--;
      at = lower.indexOf(needle, at + 1);
    }
    if (at < 0) continue;
    start = Math.max(at - 40, source.lastIndexOf('\n', at) + 1);
    text = source.slice(start, start + 160).split('\n')[0] ?? '';
    break;
  }
  const author = message?.dataset.testid === 'chat-user-message' ? 'You' : message ? 'Agent' : 'Earlier message';
  return { author, text: text || query, time };
}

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
        const { author, text, time } = preview(match, query, root);
        const index = start + i;
        return (
          <button
            type="button"
            key={index}
            data-testid={'chat-find-result-' + index}
            aria-current={index === activeIndex}
            onClick={() => onChoose(index)}
            className="flex w-full items-center gap-2 px-3 py-1 text-left text-[13px] hover:bg-accent focus-visible:focus-line-inset aria-current:bg-accent"
          >
            <span className="shrink-0 text-muted-foreground">{author}</span>
            <span className="min-w-0 flex-1 truncate">{text}</span>
            <span className="shrink-0 text-muted-foreground">{time}</span>
          </button>
        );
      })}
    </div>
  );
}
