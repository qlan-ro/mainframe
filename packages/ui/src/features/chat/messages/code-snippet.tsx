/** `L42–46` / `L42` — shared snippet helpers for review-comment cards. */
import { useState, type ComponentProps } from 'react';
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block';

export function SnippetLines({
  lines,
  start,
  ...props
}: { lines: readonly string[]; start: number } & ComponentProps<typeof CodeBlockContent>) {
  return (
    <CodeBlockContent {...props} lineNumbers startLine={start}>
      {lines.map((line, index) => (
        <CodeBlockLine key={index}>{line}</CodeBlockLine>
      ))}
    </CodeBlockContent>
  );
}

/** `L42–46` / `L42` — shared with ReviewCommentCard. */
export function rangeLabel(range: { start: number; end?: number }): string {
  return range.end != null && range.end !== range.start ? `L${range.start}–${range.end}` : `L${range.start}`;
}

const COLLAPSED_LINES = 7;

export function SnippetBlock({ id, lines, start }: { id: string; lines: readonly string[]; start: number }) {
  const [expanded, setExpanded] = useState(false);
  const needsClamp = lines.length > COLLAPSED_LINES;
  const collapsed = needsClamp && !expanded;

  return (
    <CodeBlock size="sm" variant="inset">
      <div className="relative">
        <SnippetLines
          data-testid={`chat-user-snippet-scroll-${id}`}
          className={cn(
            'group-data-[size=sm]/code-block:py-0',
            collapsed && 'max-h-[7lh] overflow-y-hidden',
            expanded && 'max-h-[240px]',
          )}
          lines={lines}
          start={start}
        />
        {collapsed && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-[linear-gradient(to_bottom,transparent,var(--muted))]"
          />
        )}
      </div>

      {needsClamp && (
        <button
          data-testid={`chat-user-snippet-expand-${id}`}
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="mt-px flex w-full items-center justify-center gap-1 border-t border-border bg-card py-1.5 text-xs font-semibold text-accent-ink hover:bg-muted focus-visible:focus-line-inset"
        >
          {expanded ? 'Collapse' : `Show all ${lines.length} lines`}
          {expanded ? <ChevronUpIcon size={10} /> : <ChevronDownIcon size={10} />}
        </button>
      )}
    </CodeBlock>
  );
}
