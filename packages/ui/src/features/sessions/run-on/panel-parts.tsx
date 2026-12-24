import type { ReactNode } from 'react';

const KEPT_PARTS = 2;

/** The end of a path, which tells folders apart; the whole of it is in the title. */
export function pathEnd(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > KEPT_PARTS + 1 ? `…/${parts.slice(-KEPT_PARTS).join('/')}` : path;
}

export const Mono = ({ children, title }: { children: ReactNode; title?: string }) => (
  <code title={title} className="font-mono text-meta/4.5 text-ink-secondary wrap-anywhere">
    {children}
  </code>
);

export const PathText = ({ path }: { path: string }) => <Mono title={path}>{pathEnd(path)}</Mono>;

export const Actions = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2 pt-1">{children}</div>
);
