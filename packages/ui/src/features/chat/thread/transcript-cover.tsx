import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

const PageContext = createContext<ReactNode>(null);
const ShownContext = createContext(false);

interface ProviderProps {
  page: ReactNode;
  shown: boolean;
  children: ReactNode;
}

/** Puts `page` over the transcript of the thread inside. */
export function TranscriptCoverProvider({ page, shown, children }: ProviderProps) {
  return (
    <PageContext.Provider value={page}>
      <ShownContext.Provider value={shown}>{children}</ShownContext.Provider>
    </PageContext.Provider>
  );
}

export const useTranscriptCovered = () => useContext(ShownContext);

/**
 * A page over the transcript, above the same message box. Both stay mounted and keep their size, so
 * switching between them loses neither's scroll position.
 */
export function TranscriptCover({ bottom = 0 }: { bottom?: number }) {
  const page = useContext(PageContext);
  const shown = useContext(ShownContext);
  if (!page) return null;
  return (
    <div
      inert={!shown}
      style={{ bottom }}
      className={cn('absolute inset-x-0 top-0 z-20 bg-background', !shown && 'invisible')}
    >
      {page}
    </div>
  );
}
