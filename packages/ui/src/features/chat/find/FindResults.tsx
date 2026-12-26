import { useContext } from 'react';
import { FindContext, type FindMatch } from './find-in-chat-store';

function preview(match: FindMatch, query: string, root: Element | null) {
  const message = root?.querySelector<HTMLElement>('[data-message-id="' + CSS.escape(match.messageId) + '"]');
  const part = [...(message?.querySelectorAll<HTMLElement>('[data-text-part]') ?? [])].find((el) =>
    el.textContent?.toLowerCase().includes(query.toLowerCase()),
  );
  const text = part?.textContent ?? '';
  const start = Math.max(0, text.toLowerCase().indexOf(query.toLowerCase()) - 40);
  const author = message?.dataset.testid === 'chat-user-message' ? 'You' : message ? 'Agent' : 'Earlier message';
  return { author, text: text.slice(start, start + 160) || query };
}

export function FindResults({ root, onChoose }: { root: Element | null; onChoose: (index: number) => void }) {
  const store = useContext(FindContext);
  const { matches, activeIndex, query } = store();
  const start = Math.max(0, activeIndex - 3);
  return (
    <div
      data-testid="chat-find-results"
      className="absolute inset-x-0 top-full z-30 max-h-52 overflow-auto rounded-b-md border bg-popover shadow-mf-pop"
    >
      {matches.slice(start, start + 7).map((match, i) => {
        const { author, text } = preview(match, query, root);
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
            <span className="truncate">{text}</span>
          </button>
        );
      })}
    </div>
  );
}
