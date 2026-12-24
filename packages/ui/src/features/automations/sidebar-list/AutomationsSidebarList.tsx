/**
 * AutomationsSidebarList — the sidebar's Automations view (the nav rail's
 * third list), for every project. "New
 * automation" is its own action row (`NewAutomationRow`, mirroring Chats'
 * `NewSessionRow`) — there is no "Open the library" affordance any more
 * (2026-10 redesign: the body never lists automations, so there is nothing
 * to open). A row opens the automation's details in the body; "needs you" rows sort first. The
 * pending dot lives on the rail.
 */
import { useMemo } from 'react';
import { Plus, Zap } from 'lucide-react';
import { SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { useNow } from '@/lib/use-now';
import { useProjects } from '@/features/sessions/use-projects';
import { useAutomationsLibrary } from '../data/use-automations-library';
import { useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';
import { useWaitingAgents } from '../data/use-waiting-agents';
import { LoadState } from '../parts/LoadState';
import { AutomationSidebarRow } from './AutomationSidebarRow';
import { deriveAutomationRows } from './automation-row-view';

/** The "New automation" row under the header — ONE CLICK, always, mirroring Chats' `NewSessionRow`. */
function NewAutomationRow({ onClick }: { onClick: () => void }) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton className="pl-1" data-testid="automations-sidebar-new" onClick={onClick}>
          <Zap />
          <span className="min-w-0 flex-1 truncate">New automation</span>
          <Plus aria-hidden className="shrink-0 text-muted-foreground" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function AutomationsSidebarList() {
  const library = useAutomationsLibrary(null);
  const loadLibrary = useAutomationsStore((s) => s.loadLibrary);
  const { projects } = useProjects();
  const interactions = useAutomationsStore((s) => s.interactions);
  const waitingAgents = useWaitingAgents(library.runs);
  const openHost = useAutomationsNav((s) => s.openHost);
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const describeOpen = useAutomationsNav((s) => s.describeOpen);
  const detailsAutomationId = useAutomationsNav((s) => s.detailsAutomationId);
  const openEditor = useAutomationsNav((s) => s.openEditor);
  const openDetails = useAutomationsNav((s) => s.openDetails);
  // Ticks so the "last ran" column keeps counting while the list is idle.
  const now = useNow();
  const rows = useMemo(
    () => deriveAutomationRows(library.definitions, library.runs, interactions, waitingAgents),
    [library.definitions, library.runs, interactions, waitingAgents],
  );

  // Highlights the row for whatever the body is actually showing: editing an
  // existing automation keeps its row lit (details stays open underneath it,
  // 2026-10 redesign); a brand-new draft or Describe lights nothing, even if
  // some other row's details happened to be open a moment ago.
  const activeAutomationId =
    editorTarget?.mode === 'edit'
      ? editorTarget.automationId
      : editorTarget != null || describeOpen
        ? null
        : detailsAutomationId;

  const openNew = () => {
    openHost();
    openEditor({ mode: 'new' });
  };

  return (
    <>
      <SidebarHeader className="gap-3">
        <div className="flex h-9 items-center pl-1">
          <span className="text-base font-semibold">Automations</span>
        </div>
        <NewAutomationRow onClick={openNew} />
      </SidebarHeader>
      <SidebarScrollRegion>
        <div className="flex flex-col gap-0.5 px-2">
          {rows.length === 0 && (library.error != null || library.loadedAt == null) ? (
            <div className="px-2 py-3">
              <LoadState
                what="automations"
                error={library.error}
                onRetry={() => void loadLibrary(null)}
                testId="automations-sidebar"
              />
            </div>
          ) : rows.length === 0 ? (
            <div
              data-testid="automations-sidebar-empty"
              className="px-2 py-6 text-center text-xs text-muted-foreground"
            >
              No automations yet.
            </div>
          ) : (
            rows.map((row) => (
              <AutomationSidebarRow
                key={row.id}
                row={row}
                project={projects.length > 1 ? projects.find((p) => p.id === row.projectId) : undefined}
                now={now}
                selected={row.id === activeAutomationId}
                onOpen={() => {
                  openHost();
                  openDetails(row.id);
                }}
              />
            ))
          )}
        </div>
      </SidebarScrollRegion>
    </>
  );
}
