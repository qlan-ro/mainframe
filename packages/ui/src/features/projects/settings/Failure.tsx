import type { ReactNode } from 'react';

/** Why the last change didn't happen, or nothing. */
export function Failure({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm text-fail">
      {children}
    </p>
  );
}
