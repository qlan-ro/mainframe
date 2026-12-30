/**
 * AutomationsSurface — the body's Automations view (the `SidebarInset`
 * content while `sidebarView` is 'automations'). Loads every project's
 * automations; the open editor narrows the store's `scopeProjectId` itself.
 */
import { CenteredState } from '@/features/shared/CenteredState';
import React, { Suspense } from 'react';
import { useAutomationsLibrary } from './data/use-automations-library';
import { AutomationsView } from './AutomationsView';

export function AutomationsSurface(): React.ReactElement {
  useAutomationsLibrary(null);

  return (
    <Suspense fallback={<CenteredState state="loading" message="Loading automations…" onRetry={null} />}>
      <AutomationsView />
    </Suspense>
  );
}
