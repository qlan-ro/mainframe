/**
 * TokenChip — read-only render of a resolved token (ts153 wf2-fields.jsx
 * `WfTokenChip`, ported off the prototype's inline `tok()` object onto the
 * contract's flat `{token: TokenRef}` chip part: a committed part carries no
 * label/color/icon of its own, so callers resolve a `TokenDescriptor` first
 * (from the current scope, or `resolve.ts` for out-of-scope refs) and this
 * component only renders the display.
 *
 * Colors are per-`TokenSourceKind`, not per-token — `sourceKindStyle` is the
 * one place that mapping lives, reused by `TokenPicker`'s row icons. Per the
 * 2026-07-11 typography audit (§1, approved drift from the prototype): the
 * hue lives on the icon + tint background only; the label text stays
 * `text-foreground` — never colored text on a colored fill.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import type { LucideIcon } from 'lucide-react';
import { Bot, Calendar, CircleDot, Clock, MessageCircle, Plug, TriangleAlert, Variable, X, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TOKEN_STEP_BUILTIN } from '../contract';
import type { TokenDescriptor, TokenSourceKind } from '../domain/tokens';

interface SourceStyle {
  icon: LucideIcon;
  iconClass: string;
  tintClass: string;
  borderClass: string;
}

const SOURCE_STYLE: Record<TokenSourceKind, SourceStyle> = {
  builtin: { icon: Clock, iconClass: 'text-muted-foreground', tintClass: 'bg-muted', borderClass: 'border-border' },
  trigger: {
    icon: Zap,
    iconClass: 'text-mf-auto-kind-call',
    tintClass: 'bg-mf-auto-kind-call/12',
    borderClass: 'border-mf-auto-kind-call/30',
  },
  agent: { icon: Bot, iconClass: 'text-accent-ink', tintClass: 'bg-primary/12', borderClass: 'border-primary/30' },
  askme: {
    icon: MessageCircle,
    iconClass: 'text-mf-auto-kind-question',
    tintClass: 'bg-mf-auto-kind-question/12',
    borderClass: 'border-mf-auto-kind-question/30',
  },
  action: {
    icon: Plug,
    iconClass: 'text-mf-auto-violet',
    tintClass: 'bg-mf-auto-violet/12',
    borderClass: 'border-mf-auto-violet/30',
  },
  item: {
    icon: CircleDot,
    iconClass: 'text-mf-auto-kind-loop',
    tintClass: 'bg-mf-auto-kind-loop/12',
    borderClass: 'border-mf-auto-kind-loop/30',
  },
  variable: {
    icon: Variable,
    iconClass: 'text-mf-accent-violet',
    tintClass: 'bg-mf-accent-violet/12',
    borderClass: 'border-mf-accent-violet/30',
  },
};

export function sourceKindStyle(kind: TokenSourceKind): SourceStyle {
  return SOURCE_STYLE[kind];
}

/**
 * Icon override for individual builtin tokens where the sourceKind default
 * (Clock, matching "Now") doesn't fit every member of the kind — "Today"
 * needs its own calendar glyph. A tiny per-ref exception, not a
 * reintroduction of per-token icon metadata (`domain/tokens.ts` keeps
 * icons out of `TokenDescriptor` on purpose).
 */
export function tokenIcon(descriptor: Pick<TokenDescriptor, 'sourceKind' | 'ref'>): LucideIcon {
  if (
    descriptor.sourceKind === 'builtin' &&
    descriptor.ref.stepId === TOKEN_STEP_BUILTIN &&
    descriptor.ref.output === 'today'
  ) {
    return Calendar;
  }
  return SOURCE_STYLE[descriptor.sourceKind].icon;
}

export interface TokenChipProps {
  /** The resolved token, or `null` when its producer no longer exists — renders a "Missing value" chip instead of crashing (validate.ts pins the real issue on the step). */
  descriptor: TokenDescriptor | null;
  /** The drilled-in sub-field (`TokenRef.field`), rendered as "› field". */
  field?: string;
  onRemove?: () => void;
  testId?: string;
}

export function TokenChip({ descriptor, field, onRemove, testId }: TokenChipProps) {
  if (!descriptor) {
    return (
      <span
        data-testid={testId}
        className="inline-flex h-[20px] max-w-[min(220px,100%)] items-center gap-1 rounded-full border border-fail/30 bg-fail/10 px-2 align-middle text-xs font-medium text-foreground"
      >
        <TriangleAlert size={12} className="text-fail" aria-hidden />
        Missing value
        {onRemove && (
          <button
            type="button"
            aria-label="Remove the missing value"
            data-testid={testId ? `${testId}-remove` : undefined}
            onClick={onRemove}
            className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full text-fail hover:bg-fail/15"
          >
            <X size={9} aria-hidden />
          </button>
        )}
      </span>
    );
  }

  const style = SOURCE_STYLE[descriptor.sourceKind];
  const Icon = tokenIcon(descriptor);
  return (
    <span
      data-testid={testId}
      className={cn(
        'inline-flex h-[20px] max-w-[min(220px,100%)] items-center gap-1 rounded-full border align-middle text-xs font-medium text-foreground',
        onRemove ? 'pl-[7px] pr-1' : 'px-2',
        style.tintClass,
        style.borderClass,
      )}
    >
      <Icon size={12} className={cn('shrink-0', style.iconClass)} aria-hidden />
      <FadeLabel>
        {descriptor.label}
        {field && <span className="text-muted-foreground"> › {field}</span>}
      </FadeLabel>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${descriptor.label}`}
          data-testid={testId ? `${testId}-remove` : undefined}
          onClick={onRemove}
          className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10"
        >
          <X size={9} aria-hidden />
        </button>
      )}
    </span>
  );
}
