import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { FadeLabel } from './fade-label';

interface TruncatedWithTooltipProps extends Omit<ComponentPropsWithoutRef<'span'>, 'children'> {
  text: string;
  /** Defaults to `text`; pass something richer (a full path behind a basename) to always offer the tooltip. */
  tooltip?: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  contentClassName?: string;
  delayDuration?: number;
  skipDelayDuration?: number;
  disableHoverableContent?: boolean;
}

export function TruncatedWithTooltip({ text, side = 'top', delayDuration, ...props }: TruncatedWithTooltipProps) {
  return text ? (
    <FadeLabel tooltipSide={side} tooltipDelay={delayDuration} {...props}>
      {text}
    </FadeLabel>
  ) : null;
}
