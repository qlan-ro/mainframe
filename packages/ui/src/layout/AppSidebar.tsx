/**
 * AppSidebar — the sidebar as a VIEW HOST. `sidebarView` in ui-prefs says which
 * list it shows; this renders that view's header + body, and the shared footer,
 * inside the one `Sidebar` shell. Each view owns its own data. Every view but
 * the chats starts with a row that leads back to them.
 */
import { lazy, Suspense } from 'react';
import { Sidebar, SidebarRail, useSidebar } from '@/components/ui/sidebar';
import { OfflineLine } from '@/features/daemon/OfflineLine';
import { SessionSidebar } from '@/features/sessions/SessionSidebar';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import { useUiPrefs, type SidebarView } from '@/store/ui-prefs';
import { AppSidebarFooter } from './AppSidebarFooter';
import { BackRow } from './BackRow';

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
    <Suspense fallback={<div className="flex-1" />}>
      {view === 'tasks' && <TasksSidebarList />}
      {view === 'automations' && <AutomationsSidebarList />}
      {view === 'advisor' && <AdvisorSidebarList />}
      {view === 'settings' && <SettingsSidebar />}
    </Suspense>
  );
}

export function AppSidebar() {
  const { open } = useSidebar();
  const view = useUiPrefs((s) => s.sidebarView);
  const setView = useUiPrefs((s) => s.setSidebarView);
  return (
    <Sidebar collapsible="offcanvas" data-view={view}>
      <div className="flex min-h-0 flex-1 flex-col" inert={!open}>
        {view !== 'chats' && <BackRow onClick={() => setView('chats')} />}
        <MfErrorBoundary part="the sidebar" resetKey={view}>
          <SidebarViewBody view={view} />
        </MfErrorBoundary>
        {view === 'chats' && <OfflineLine />}
        <AppSidebarFooter />
      </div>
      <SidebarRail />
    </Sidebar>
  );
}
