import { useEffect, useState, useMemo, Fragment } from 'react';
import { ChevronRight, Plus, Zap } from 'lucide-react';
import { SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { cn } from '@/lib/utils';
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
          <span className="flex-1">New automation</span>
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
                onRetry={() => loadLibrary(null)}
                testId="automations-sidebar"
              />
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
  return (
    <RunHistory
      runs={runsForAutomation(libraries, id)}
      selectedRunId={selected}
      onSelect={select}
      runsUnknown={!!library?.runsUnknown.includes(id)}
      loadError={library?.error ?? null}
      onRetry={() => useAutomationsStore.getState().loadLibrary(null)}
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
  const editing = useAutomationsNav((s) => s.editorTarget != null);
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
          <button
            type="button"
            className="mt-2 flex h-7 w-full items-center gap-1 rounded-md px-2 text-xs font-semibold text-muted-foreground focus-visible:focus-line-inset"
            data-testid={'automations-group-' + index}
            aria-expanded={!closed}
            onClick={() => setFolded(closed ? folded.filter((g) => g !== group) : [...folded, group])}
          >
            <ChevronRight aria-hidden className={cn('size-3 transition-transform', !closed && 'rotate-90')} />
            <span className="flex-1 text-left">{group}</span>
            <span className="tabular-nums">{items.length}</span>
          </button>
        )}
        {!closed &&
          items.map((row) => (
            <Fragment key={row.id}>
              <AutomationSidebarRow
                row={row}
                project={projects.length > 1 ? projects.find((p) => p.id === row.projectId)?.name : undefined}
                selected={selected === row.id}
                showsRuns={selected === row.id && !editing}
                onOpen={() => open(row)}
              />
              {selected === row.id && !editing && <Recent id={row.id} />}
            </Fragment>
          ))}
      </Fragment>
    );
  });
}
