import { FadeLabel } from '@/components/ui/fade-label';
import type { ReactNode } from 'react';

const KEPT_PARTS = 2;

/** The end of a path, which tells folders apart; the whole of it is in the tooltip. */
export function pathEnd(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > KEPT_PARTS + 1 ? `…/${parts.slice(-KEPT_PARTS).join('/')}` : path;
}

export const Mono = ({ children, title }: { children: ReactNode; title?: string }) => (
  <FadeLabel
    tooltip={title}
    className="inline-block max-w-full align-bottom font-mono text-meta/4.5 text-ink-secondary"
  >
    {children}
  </FadeLabel>
);

export const PathText = ({ path }: { path: string }) => <Mono title={path}>{pathEnd(path)}</Mono>;

export const Actions = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>
);
