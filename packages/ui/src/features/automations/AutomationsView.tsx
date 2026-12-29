/**
 * AutomationsView — the body switch (editor | describe | details, in that
 * precedence order; an empty state otherwise). 2026-10 redesign: the body never lists automations again — the
 * sidebar list (`sidebar-list/AutomationsSidebarList`) is the only "browse"
 * surface, so there is no library section, no "Workflows" breadcrumb/count,
 * and no back button here any more.
 *
 * What is open puts its name and buttons in the view's one bar (`InViewHeader`).
 */
import { CenteredState } from '@/features/shared/CenteredState';
import React, { lazy, Suspense } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAutomationsNav } from './data/use-automations-nav';
import { useReloadLibrary } from './data/use-automations-library';
import { selectModalLibrary, useAutomationsStore } from './data/use-automations-store';
import { DescribeFlow } from './describe/DescribeFlow';
import { BlankState } from './library/BlankState';
import { DESCRIBE_ENABLED } from './flags';
import { LoadState } from './parts/LoadState';
import { loadDetails, loadEditor } from './sections';

const AutomationEditor = lazy(loadEditor);
const AutomationDetails = lazy(loadDetails);

/**
 * Nothing selected: `BlankState`'s two creation paths when the scope has no
 * automations at all, else a quiet "pick one from the sidebar" prompt — the
 * sidebar list is the only place to browse, so this is never a second
 * library.
 */
function EmptyBody({ hasAny, onNew }: { hasAny: boolean; onNew: () => void }): React.ReactElement {
  const openDescribe = useAutomationsNav((s) => s.openDescribe);

  if (!hasAny) {
    return (
      <div data-testid="automations-blank" className="h-full">
        <BlankState onDescribe={openDescribe} onBuild={onNew} describeEnabled={DESCRIBE_ENABLED} />
      </div>
    );
  }

  return (
    <div data-testid="automations-empty" className="flex h-full flex-col items-center justify-center gap-[12px]">
      <span className="text-sm text-muted-foreground">Select an automation</span>
      <Button data-testid="automations-empty-new" onClick={onNew}>
        <Plus aria-hidden />
        New automation
      </Button>
    </div>
  );
}

export function AutomationsView(): React.ReactElement {
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const describeOpen = useAutomationsNav((s) => s.describeOpen);
  const detailsAutomationId = useAutomationsNav((s) => s.detailsAutomationId);
  const openEditor = useAutomationsNav((s) => s.openEditor);
  const library = useAutomationsStore(selectModalLibrary);
  const reload = useReloadLibrary();

  return (
    <div
      data-testid="automations-view"
      className="@container/automations flex h-full min-h-0 flex-col bg-background font-sans"
    >
      <Suspense fallback={<CenteredState state="loading" message="Loading automations…" onRetry={null} />}>
        <div className="min-h-0 flex-1 overflow-hidden">
          {editorTarget ? (
            <div data-testid="automations-section-editor" className="h-full overflow-hidden">
              <AutomationEditor />
            </div>
          ) : describeOpen ? (
            <div data-testid="automations-section-describe" className="h-full overflow-hidden">
              <DescribeFlow />
            </div>
          ) : detailsAutomationId ? (
            <div data-testid="automations-section-details" className="h-full overflow-hidden">
              <AutomationDetails />
            </div>
          ) : library.definitions.length === 0 && (library.error != null || library.loadedAt == null) ? (
            <div className="grid h-full place-items-center p-[32px]">
              <LoadState what="your automations" error={library.error} onRetry={reload} testId="automations-library" />
            </div>
          ) : (
            <EmptyBody hasAny={library.definitions.length > 0} onNew={() => openEditor({ mode: 'new' })} />
          )}
        </div>
      </Suspense>
    </div>
  );
}
