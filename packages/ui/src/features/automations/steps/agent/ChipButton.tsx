/**
 * ChipButton — one choice under the Agent step's request, as plain words.
 *
 * It shows only its *value*; the field it configures is carried on
 * `aria-label`, and the icon names it for sighted users. The visible hover hint is a
 * `Hint` at the call site — it has to wrap the menu trigger, which is outside
 * this component.
 */
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const CHIP_BASE = [
  'flex h-6 max-w-full shrink-0 items-center gap-1.5 rounded-sm text-body transition-colors',
  'hover:text-foreground data-[state=open]:text-foreground',
  'disabled:pointer-events-none disabled:opacity-50 focus-visible:focus-line',
].join(' ');

export interface ChipButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  /** Descriptive name of the field, e.g. `Model: Claude · Sonnet 5`. */
  label: string;
  testId: string;
  destructive?: boolean;
  /** A wrong-but-not-broken setting — outranked by `destructive` when both are set. */
  caution?: boolean;
  chevron?: boolean;
  children: ReactNode;
}

function tintClass(destructive: boolean | undefined, caution: boolean | undefined): string {
  if (destructive) return 'text-destructive';
  if (caution) return 'text-warning';
  return 'text-muted-foreground';
}

export const ChipButton = forwardRef<HTMLButtonElement, ChipButtonProps>(function ChipButton(
  { icon: Icon, label, testId, destructive, caution, chevron, children, className, type, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      data-testid={testId}
      aria-label={label}
      className={cn(CHIP_BASE, tintClass(destructive, caution), className)}
      {...props}
    >
      <Icon size={14} className="shrink-0" aria-hidden />
      {children}
      {chevron && <ChevronDown size={12} className="shrink-0 text-muted-foreground" aria-hidden />}
    </button>
  );
});
