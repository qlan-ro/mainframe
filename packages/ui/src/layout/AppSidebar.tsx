/**
 * AppSidebar — the sidebar as a VIEW HOST. The nav rail chooses which list it
 * shows (`sidebarView` in ui-prefs); this renders that view's header + body
 * inside the one `Sidebar` shell. Each view owns its own data.
 */
import { lazy, Suspense } from 'react';
import { Sidebar, SidebarRail } from '@/components/ui/sidebar';
import { SessionSidebar } from '@/features/sessions/SessionSidebar';
import { useUiPrefs, type SidebarView } from '@/store/ui-prefs';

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

export function AppSidebar() {
  const view = useUiPrefs((s) => s.sidebarView);
  return (
    <Sidebar collapsible="offcanvas" data-view={view}>
      <SidebarViewBody view={view} />
      <SidebarRail />
    </Sidebar>
  );
}
