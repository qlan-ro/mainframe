import type { ReactNode } from 'react';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import type { RunTab } from '@/store/run-pane';
import { isFileTab } from '@/store/run-pane-file-tabs';
import { useTabUnsaved } from '../use-tab-unsaved';

/** Keeps a tab that breaks from taking the others with it. Another file or page in the tab gets a fresh try. */
export function WorkspaceTabBoundary({ tab, active, children }: { tab: RunTab; active: boolean; children: ReactNode }) {
  const unsaved = useTabUnsaved(tab);
  return (
    <MfErrorBoundary
      part={tab.title}
      hidden={!active}
      resetKey={tab.path ?? tab.url ?? tab.config}
      file={isFileTab(tab) && !unsaved}
    >
      {children}
    </MfErrorBoundary>
  );
}
