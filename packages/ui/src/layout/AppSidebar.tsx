/**
 * AppSidebar — the sidebar as a VIEW HOST. `sidebarView` in ui-prefs says which
 * list it shows; this renders that view's header + body, and the shared footer,
 * inside the one `Sidebar` shell. Each view owns its own data. Every view but
 * the chats starts with a row that leads back to them.
 */
import { lazy, Suspense } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sidebar, SidebarRail, useSidebar } from '@/components/ui/sidebar';
import { SessionSidebar } from '@/features/sessions/SessionSidebar';
import { useUiPrefs, type SidebarView } from '@/store/ui-prefs';
import { AppSidebarFooter } from './AppSidebarFooter';

const AutomationsSidebarList = lazy(() =>
  import('@/features/automations/sidebar-list/AutomationsSidebarList').then((m) => ({
    default: m.AutomationsSidebarList,
  })),
);
const AdvisorSidebarList = lazy(() =>
  import('@/features/setup-advisor/AdvisorSidebarList').then((m) => ({ default: m.AdvisorSidebarList })),
);
const SettingsSidebar = lazy(() =>
  import('@/features/settings/SettingsSidebar').then((m) => ({ default: m.SettingsSidebar })),
);
const TasksSidebarList = lazy(() =>
  import('@/features/tasks/sidebar-list/TasksSidebarList').then((m) => ({ default: m.TasksSidebarList })),
);

function SidebarViewBody({ view }: { view: SidebarView }) {
  if (view === 'chats') return <SessionSidebar />;
  return (
    <Suspense fallback={null}>
      {view === 'tasks' && <TasksSidebarList />}
      {view === 'automations' && <AutomationsSidebarList />}
      {view === 'advisor' && <AdvisorSidebarList />}
      {view === 'settings' && <SettingsSidebar />}
    </Suspense>
  );
}

function BackRow() {
  const setView = useUiPrefs((s) => s.setSidebarView);
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="sidebar-back"
      className="mx-2 mt-1 shrink-0 justify-start gap-2 px-1.5 text-muted-foreground"
      onClick={() => setView('chats')}
    >
      <ArrowLeft />
      All projects
    </Button>
  );
}

export function AppSidebar() {
  const { open } = useSidebar();
  const view = useUiPrefs((s) => s.sidebarView);
  return (
    <Sidebar collapsible="offcanvas" data-view={view}>
      <div className="flex min-h-0 flex-1 flex-col" inert={!open}>
        {view !== 'chats' && <BackRow />}
        <SidebarViewBody view={view} />
        <AppSidebarFooter />
      </div>
      <SidebarRail />
    </Sidebar>
  );
}
