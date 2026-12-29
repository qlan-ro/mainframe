/**
 * AutomationsView — the shell: a header (details only) + body switch
 * (editor | describe | details, in that precedence order; an empty state
 * otherwise). 2026-10 redesign: the body never lists automations again — the
 * sidebar list (`sidebar-list/AutomationsSidebarList`) is the only "browse"
 * surface, so there is no library section, no "Workflows" breadcrumb/count,
 * and no back button here any more.
 *
 * `AutomationDetails` (details/AutomationDetails.tsx) owns the one case that
 * still needs a header row: it portals the automation's name, a run-status
 * suffix and its actions into the slot below. The editor and Describe already
 * draw their own self-contained header bar (a back button + icon + title) —
 * `AutomationEditor.tsx`/`describe/DescribeFlow.tsx` — so this view's header
 * stays hidden while either is open, rather than doubling up.
 */
import { useProjects } from '@/features/sessions/use-projects';
import { CenteredState } from '@/features/shared/CenteredState';
import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AutomationsHeaderSlot } from './header-slot';
import { useAutomationsNav } from './data/use-automations-nav';
import { useReloadLibrary } from './data/use-automations-library';
import { selectModalLibrary, useAutomationsStore } from './data/use-automations-store';
import { DescribeFlow } from './describe/DescribeFlow';
import { DESCRIBE_ENABLED } from './flags';
import { LoadState } from './parts/LoadState';
import { loadDetails, loadEditor } from './sections';

const AutomationEditor = lazy(loadEditor);
const AutomationDetails = lazy(loadDetails);

/** Nothing selected. The sidebar list is the only place to browse, so this never lists anything. */
function EmptyBody({ hasAny }: { hasAny: boolean }): React.ReactElement {
  const openEditor = useAutomationsNav((s) => s.openEditor);
  const openDescribe = useAutomationsNav((s) => s.openDescribe);
  return (
    <div data-testid="automations-empty" className="flex h-full flex-col items-center justify-center gap-3">
      <span className="text-sm text-muted-foreground">{hasAny ? 'Select an automation' : 'No automations yet'}</span>
      <div className="flex gap-2">
        {DESCRIBE_ENABLED && (
          <Button variant="outline" data-testid="automations-empty-describe" onClick={openDescribe}>
            Describe it
          </Button>
        )}
        <Button data-testid="automations-empty-new" onClick={() => openEditor({ mode: 'new' })}>
          <Plus aria-hidden />
          New automation
        </Button>
      </div>
    </div>
  );
}

/** The first visit goes straight to the form of a new automation, which starts in one of the projects. */
function useFirstVisit(loaded: boolean, hasAny: boolean): void {
  const introduce = useAutomationsNav((s) => s.introduce);
  useEffect(() => {
    if (loaded || hasAny) introduce(hasAny);
  }, [loaded, hasAny, introduce]);
}

export function AutomationsView(): React.ReactElement {
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const describeOpen = useAutomationsNav((s) => s.describeOpen);
  const detailsAutomationId = useAutomationsNav((s) => s.detailsAutomationId);
  const library = useAutomationsStore(selectModalLibrary);
  const reload = useReloadLibrary();
  const { listed } = useProjects();
  useFirstVisit(library.loadedAt != null && library.error == null && listed, library.definitions.length > 0);

  // Only Details uses the shared header slot — editor/describe draw their own.
  const showDetailsHeader = editorTarget == null && !describeOpen && detailsAutomationId != null;

  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);

  return (
    <div
      data-testid="automations-view"
      className="@container/automations flex h-full min-h-0 flex-col bg-background font-sans"
    >
      {showDetailsHeader && (
        <div className="flex h-[52px] flex-shrink-0 items-center pr-6 pl-5">
          <div ref={setHeaderSlot} className="flex min-w-0 flex-1 items-center gap-2.5" />
        </div>
      )}

      <AutomationsHeaderSlot.Provider value={headerSlot}>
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
                <LoadState
                  what="your automations"
                  error={library.error}
                  onRetry={reload}
                  testId="automations-library"
                />
              </div>
            ) : (
              <EmptyBody hasAny={library.definitions.length > 0} />
            )}
          </div>
        </Suspense>
      </AutomationsHeaderSlot.Provider>
    </div>
  );
}
