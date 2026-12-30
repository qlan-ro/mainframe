import type { AnchorHTMLAttributes } from 'react';

/** Shows where a link leads and goes nowhere: what it names may be something else on this machine. */
export function InertLink({ href, children }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const shown = href && children !== href ? ` (${href})` : '';
  return (
    <span className="wrap-anywhere">
      {children}
      {shown && <span className="text-muted-foreground">{shown}</span>}
    </span>
  );
}
