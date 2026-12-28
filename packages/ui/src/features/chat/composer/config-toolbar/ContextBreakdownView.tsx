/**
 * The context card's `/context` view: one bar, then a row per slice. The conversation, which grows
 * and which compaction frees, takes the card's full status tone; everything the agent loads by
 * itself is one paler slice whose parts unfold under its row. The auto-compact buffer sits hatched
 * at the right end, with the free space between them.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ContextBreakdown, ContextCategory } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { formatTokenCount } from '@/features/session-panel/context-tokens';

const OVERHEAD = 'bg-current opacity-50';
const BUFFER =
  'opacity-60 bg-[repeating-linear-gradient(135deg,currentColor_0_1.5px,transparent_1.5px_4px)] bg-transparent';

/** Share of the window, the way `/context` prints it: one decimal, `<0.1%` for slivers. */
export function windowShare(tokens: number, maxTokens: number): string {
  const share = (tokens / maxTokens) * 100;
  if (share > 0 && share < 0.1) return '<0.1%';
  return `${share.toFixed(1)}%`;
}

const NAMES: Partial<Record<ContextCategory['kind'], string>> = {
  buffer: 'Kept free for compacting',
  free: 'Free',
};

type Props = { breakdown: ContextBreakdown; percent: number; tone: string };

export function ContextBreakdownView({ breakdown, percent, tone }: Props) {
  const [expanded, setExpanded] = useState(false);
  const { categories, maxTokens } = breakdown;
  const conversation = categories.filter((c) => c.id === 'messages');
  const overhead = categories.filter((c) => c.kind === 'used' && c.id !== 'messages');
  const rest = categories.filter((c) => c.kind !== 'used');
  const buffer = rest.filter((c) => c.kind === 'buffer');
  const total = sum(overhead);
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
        <BarSlice share={sum(conversation) / maxTokens} className="bg-current" />
        <BarSlice share={total / maxTokens} className={OVERHEAD} />
        <span className="flex-1" />
        <BarSlice share={sum(buffer) / maxTokens} className={BUFFER} />
      </div>
      <ul aria-label="Context breakdown" className={cn('flex flex-col gap-1 text-meta', tone)}>
        {conversation.map((c) => (
          <CategoryRow key={c.id} category={c} label="Conversation" swatch="bg-current" maxTokens={maxTokens} />
        ))}
        {overhead.length > 0 && (
          <li>
            <button
              type="button"
              data-testid="composer-context-overhead"
              aria-expanded={expanded}
              className="flex w-full items-center gap-2 rounded-xs text-left focus-visible:focus-line"
              onClick={() => setExpanded(!expanded)}
            >
              <Swatch className={OVERHEAD} />
              <span className="flex min-w-0 flex-1 items-center gap-1 text-foreground">
                Instructions and tools
                <ChevronRight
                  aria-hidden
                  className={cn('size-3 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')}
                />
              </span>
              <Amounts tokens={total} maxTokens={maxTokens} />
            </button>
          </li>
        )}
        {expanded && overhead.map((c) => <CategoryRow key={c.id} category={c} label={c.label} maxTokens={maxTokens} />)}
        {rest.map((c) => (
          <CategoryRow
            key={c.id}
            category={c}
            label={NAMES[c.kind] ?? c.label}
            swatch={c.kind === 'buffer' ? BUFFER : 'bg-foreground/10'}
            maxTokens={maxTokens}
          />
        ))}
      </ul>
    </>
  );
}

const sum = (categories: ContextCategory[]) => categories.reduce((total, c) => total + c.tokens, 0);

function BarSlice({ share, className }: { share: number; className: string }) {
  if (share <= 0) return null;
  return <span className={cn('h-full shrink-0', className)} style={{ width: `${Math.min(100, share * 100)}%` }} />;
}

const Swatch = ({ className }: { className: string }) => (
  <span aria-hidden className={cn('size-2 shrink-0 rounded-[2px]', className)} />
);

function Amounts({ tokens, maxTokens }: { tokens: number; maxTokens: number }) {
  return (
    <>
      <span className="text-muted-foreground tabular-nums">{formatTokenCount(tokens)}</span>
      <span className="w-11 text-right text-muted-foreground tabular-nums">{windowShare(tokens, maxTokens)}</span>
    </>
  );
}

interface CategoryRowProps {
  category: ContextCategory;
  label: string;
  /** Its colour in the bar; a part of the folded row has none and stands indented. */
  swatch?: string;
  maxTokens: number;
}

function CategoryRow({ category, label, swatch, maxTokens }: CategoryRowProps) {
  return (
    <li
      data-testid={`composer-context-category-${category.id}`}
      className={cn('flex items-center gap-2', !swatch && 'pl-6')}
    >
      {swatch && <Swatch className={swatch} />}
      <FadeLabel className="flex-1 text-foreground">{label}</FadeLabel>
      <Amounts tokens={category.tokens} maxTokens={maxTokens} />
    </li>
  );
}
