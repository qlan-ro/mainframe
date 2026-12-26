import { useEffect, useState, useMemo, Fragment } from 'react';
import { Plus, Zap } from 'lucide-react';
import { SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { SectionHeader } from '@/components/ui/section-header';
import { RunHistory } from '../details/RunHistory';
import { runsForAutomation } from '../data/library-cache';
import type { AutomationRowVm } from './automation-row-view';
import { reseedOnReconnect } from '@/app/reseed-on-reconnect';
import { useProjects } from '@/features/sessions/use-projects';
import { daemonWs } from '@/lib/daemon/ws-client';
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

/** Every automation, kept current: next runs as time passes, and everything once a lost connection is back. */
function useFreshLibrary() {
  const library = useAutomationsLibrary(null);
  const loadLibrary = useAutomationsStore((s) => s.loadLibrary);
  const refreshDefinitions = useAutomationsStore((s) => s.refreshDefinitions);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refreshDefinitions();
    }, 30_000);
    return () => clearInterval(timer);
  }, [refreshDefinitions]);
  useEffect(() => reseedOnReconnect(daemonWs, () => void loadLibrary(null)), [loadLibrary]);
  return { library, loadLibrary };
}

function useTimetable() {
  const { library, loadLibrary } = useFreshLibrary();
  const { projects } = useProjects();
  const interactions = useAutomationsStore((s) => s.interactions);
  const waitingAgents = useWaitingAgents(library.runs);
  const openHost = useAutomationsNav((s) => s.openHost);
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const describeOpen = useAutomationsNav((s) => s.describeOpen);
  const detailsAutomationId = useAutomationsNav((s) => s.detailsAutomationId);
  const openEditor = useAutomationsNav((s) => s.openEditor);
  const openDetails = useAutomationsNav((s) => s.openDetails);
  const rows = useMemo(
    () => deriveAutomationRows(library.definitions, library.runs, interactions, waitingAgents),
    [library.definitions, library.runs, interactions, waitingAgents],
  );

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

  return { library, loadLibrary, projects, rows, openNew, openHost, openDetails, activeAutomationId };
}
export function AutomationsSidebarList() {
  const { library, loadLibrary, projects, rows, openNew, openHost, openDetails, activeAutomationId } = useTimetable();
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
            <Timetable
              rows={rows}
              selected={activeAutomationId}
              projects={projects}
              open={(row) => {
                openHost();
                openDetails(row.id, row.active?.id);
              }}
            />
          )}
        </div>
      </SidebarScrollRegion>
    </>
  );
}

function Recent({ id }: { id: string }) {
  const libraries = useAutomationsStore((s) => s.libraries);
  const library = libraries.all;
  const selected = useAutomationsNav((s) => s.selectedRunId);
  const select = useAutomationsNav((s) => s.selectRun);
  const editing = useAutomationsNav((s) => s.editorTarget != null);
  if (editing) return null;
  return (
    <RunHistory
      runs={runsForAutomation(libraries, id)}
      selectedRunId={selected}
      onSelect={select}
      runsUnknown={!!library?.runsUnknown.includes(id)}
      loadError={library?.error ?? null}
      onRetry={() => void useAutomationsStore.getState().loadLibrary(null)}
    />
  );
}

const groups = ['', 'Next runs', 'No set time', 'Off'];
export function Timetable({
  rows,
  selected,
  projects,
  open,
}: {
  rows: AutomationRowVm[];
  selected: string | null;
  projects: { id: string; name: string }[];
  open: (row: AutomationRowVm) => void;
}) {
  const [folded, setFolded] = useState<string[]>([]);
  return groups.map((group, index) => {
    const items = rows.filter(
      ({ status }) => index === (status === 'scheduled' ? 1 : status === 'idle' ? 2 : status === 'disabled' ? 3 : 0),
    );
    if (!items.length) return null;
    const closed = folded.includes(group);
    return (
      <Fragment key={group}>
        {group && (
          <SectionHeader trailing={items.length}>
            <button
              type="button"
              className="focus-visible:focus-line"
              data-testid={'automations-group-' + index}
              aria-expanded={!closed}
              onClick={() => setFolded(closed ? folded.filter((g) => g !== group) : [...folded, group])}
            >
              {group}
            </button>
          </SectionHeader>
        )}
        {!closed &&
          items.map((row) => (
            <Fragment key={row.id}>
              <AutomationSidebarRow
                row={row}
                project={projects.length > 1 ? projects.find((p) => p.id === row.projectId)?.name : undefined}
                selected={selected === row.id}
                onOpen={() => open(row)}
              />
              {selected === row.id && <Recent id={row.id} />}
            </Fragment>
          ))}
      </Fragment>
    );
  });
}
