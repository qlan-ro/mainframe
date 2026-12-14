/**
 * The picker's bare glyphs: an adapter's mark (ProviderLogo's paths, without the badge), the
 * mark of a group riding on an adapter (an endpoint such as CLIProxyAPI), and the favourites star.
 */
import type { CSSProperties } from 'react';
import { ProviderPath } from '@/features/shared/ProviderLogo';
import { providerAvatarId } from '@/features/shared/provider-avatar';
import { cn } from '@/lib/utils';

const ENDPOINT = (
  <>
    <circle cx="7" cy="6.5" r="4.2" />
    <circle cx="17.5" cy="11" r="4.2" />
    <circle cx="7.5" cy="17.5" r="4.2" />
    <path d="M7 6.5 17.5 11 7.5 17.5z" />
  </>
);

const STAR = (
  <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />
);

export type MarkKind = { adapterId: string; group?: string } | 'star';

interface PickerMarkProps {
  mark: MarkKind;
  size: number;
  className?: string;
  style?: CSSProperties;
}

export function PickerMark({ mark, size, className, style }: PickerMarkProps) {
  const body = mark === 'star' ? STAR : mark.group ? ENDPOINT : <ProviderPath id={providerAvatarId(mark.adapterId)} />;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      style={style}
    >
      {body}
    </svg>
  );
}
