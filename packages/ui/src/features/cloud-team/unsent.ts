import { useEffect } from 'react';

/** What closing the dialog around a form would lose or cut off. */
export interface Unsent {
  changed: boolean;
  saving: boolean;
}

export const NOTHING_UNSENT: Unsent = { changed: false, saving: false };

/** Tells the dialog around a form about it, until the form is gone. */
export function useReportUnsent({ changed, saving }: Unsent, report: (unsent: Unsent) => void) {
  useEffect(() => {
    report({ changed, saving });
    return () => report(NOTHING_UNSENT);
  }, [changed, saving, report]);
}
