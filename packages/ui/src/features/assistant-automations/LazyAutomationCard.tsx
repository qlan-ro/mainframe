/** The card on demand: most chats have none, and the phone's transcript has a size limit. */
import { lazy, Suspense } from 'react';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';

const AutomationCard = lazy(() => import('./AutomationCard').then((module) => ({ default: module.AutomationCard })));

export const LazyAutomationCard = ({ part }: { part: ToolPart }) => (
  <MfErrorBoundary hidden>
    <Suspense fallback={null}>
      <AutomationCard part={part} />
    </Suspense>
  </MfErrorBoundary>
);
