/**
 * ContextBreakdownView — the context card's `/context` view: one bar split by
 * what fills the window, then a row per slice.
 *
 * The slices share the card's status tone (meta, warn at 80 %, crit at 95 %)
 * and differ by strength, so no slice borrows a status hue for a meaning it
 * does not have. Messages, the slice that grows and the one compaction frees,
 * takes the full tone, as the plain bar does; the fixed overhead is graded
 * lighter in the provider's order. Used slices fill from the left, the
 * auto-compact buffer sits hatched at the right end, and free space is the
 * track between them.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { ContextBreakdown, ContextCategory } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { formatTokenCount } from '@/features/session-panel/context-tokens';

/** Strengths for the overhead slices, strongest first; a sixth and later slice reuses the last. */
const OVERHEAD_STRENGTHS = ['opacity-75', 'opacity-60', 'opacity-50', 'opacity-40', 'opacity-30'];
const BUFFER =
  'opacity-60 bg-[repeating-linear-gradient(135deg,currentColor_0_1.5px,transparent_1.5px_4px)] bg-transparent';

function sliceClass(category: ContextCategory, overheadIndex: number): string {
  if (category.kind === 'buffer') return BUFFER;
  if (category.kind === 'free') return 'bg-foreground/10';
  if (category.id === 'messages') return 'bg-current';
  return cn('bg-current', OVERHEAD_STRENGTHS[Math.min(overheadIndex, OVERHEAD_STRENGTHS.length - 1)]);
}

/** Share of the window, the way `/context` prints it: one decimal, `<0.1%` for slivers. */
export function windowShare(tokens: number, maxTokens: number): string {
  const share = (tokens / maxTokens) * 100;
  if (share > 0 && share < 0.1) return '<0.1%';
  return `${share.toFixed(1)}%`;
}

type Slice = { category: ContextCategory; className: string };

function slices(categories: ContextCategory[]): Slice[] {
  let overhead = 0;
  return categories.map((category) => {
    const className = sliceClass(category, overhead);
    if (category.kind === 'used' && category.id !== 'messages') overhead += 1;
    return { category, className };
  });
}

type Props = { breakdown: ContextBreakdown; percent: number; tone: string };

export function ContextBreakdownView({ breakdown, percent, tone }: Props) {
  const [expanded, setExpanded] = useState(false);
  const all = slices(breakdown.categories);
  const width = (tokens: number) => `${Math.min(100, (tokens / breakdown.maxTokens) * 100)}%`;
  const used = all.filter((s) => s.category.kind === 'used');
  const overhead = used.filter((s) => s.category.id !== 'messages');
  const total = overhead.reduce((sum, s) => sum + s.category.tokens, 0);
  const rows = [
    ...used.filter((s) => s.category.id === 'messages'),
    ...(expanded ? overhead : []),
    ...all.filter((s) => s.category.kind !== 'used'),
  ];
  const buffer = all.filter((s) => s.category.kind === 'buffer');
  return (
    <>
      <div
        role="progressbar"
        aria-label="Context used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.max(0, percent))}
        data-testid="composer-context-breakdown-bar"
        className={cn('flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-foreground/10', tone)}
      >
        {used.map(({ category, className }) => (
          <span
            key={category.id}
            className={cn('h-full shrink-0', className)}
            style={{ width: width(category.tokens) }}
          />
        ))}
        <span className="flex-1" />
        {buffer.map(({ category, className }) => (
          <span
            key={category.id}
            className={cn('h-full shrink-0', className)}
            style={{ width: width(category.tokens) }}
          />
        ))}
      </div>
      <ul aria-label="Context breakdown" className={cn('flex flex-col gap-1 text-meta', tone)}>
        {overhead.length > 0 && (
          <li className="order-1">
            <Button
              type="button"
              variant="ghost"
              data-testid="composer-context-overhead"
              aria-expanded={expanded}
              className="h-auto w-full gap-2 p-0 text-xs"
              onClick={() => setExpanded(!expanded)}
            >
              <span className="flex-1 text-left">Instructions and tools</span>
              {formatTokenCount(total)}
              <span className="w-11 text-right">{windowShare(total, breakdown.maxTokens)}</span>
            </Button>
          </li>
        )}
        {rows.map(({ category, className }) => (
          <li
            key={category.id}
            data-testid={`composer-context-category-${category.id}`}
            className={cn('flex items-center gap-2', category.id !== 'messages' && 'order-2')}
          >
            <span aria-hidden className={cn('size-2 shrink-0 rounded-[2px]', className)} />
            <FadeLabel className="flex-1 text-foreground">
              {category.id === 'messages'
                ? 'Conversation'
                : category.kind === 'buffer'
                  ? 'Kept free for compacting'
                  : category.kind === 'free'
                    ? 'Free'
                    : category.label}
            </FadeLabel>
            <span className="text-muted-foreground tabular-nums">{formatTokenCount(category.tokens)}</span>
            <span className="w-11 text-right text-muted-foreground tabular-nums">
              {windowShare(category.tokens, breakdown.maxTokens)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
