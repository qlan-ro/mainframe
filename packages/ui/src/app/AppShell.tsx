import { FadeLabel } from '@/components/ui/fade-label';
import { useHome } from '@/features/projects/use-home';
import { useShortcutAction as useNavShortcut } from '@/features/shortcuts/action-store';
import { TaskSessionIndex } from '../features/tasks/TaskSessionIndex';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { SharedArtifactHost } from '@/features/cloud/SharedArtifactHost';
import { BranchHost } from '@/features/branch-view';
import { VoiceHost } from '@/features/voice/VoiceHost';
import { MoveHost } from '@/features/session-moves/MoveHost';
import { WorkerSetupHost } from '@/features/worker-setup/WorkerSetupHost';
import { BannerHost } from '@/features/banners/BannerHost';
import { QuitQuestion } from '@/features/quit/QuitQuestion';
import { SelectedTextHost } from '@/features/sessions/new-thread/SelectedTextHost';
import { InvitationLinkHost } from '@/features/cloud/InvitationLinkHost';
import { WorkerHost } from '@/features/daemon/WorkerHost';
import { CloudSync } from '@/features/cloud/workspace';
import { WorkerLinks } from '@/features/projects/WorkerLinks';
import { ReleaseForks } from '@/features/cloud/release-forks';
import { lazy, Suspense, useState } from 'react';
import { AssistantRuntimeProvider } from '@assistant-ui/react';
import { SettingsTitle } from '@/features/settings/SettingsTitle';
import { ListChecks, ScanSearch, Settings, type LucideIcon } from 'lucide-react';
import { BoltIcon } from '@/components/ui/glyphs';
import { ViewHeaderSlot } from '@/lib/view-header';
import { cn } from '@/lib/utils';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { KeptFormsOutlet } from '../features/shared/KeptForm';
import { TasksModalHost } from '../features/tasks/TasksModalHost';
import { AutomationsHost } from '../features/automations/AutomationsHost';
import { FreeUpSpaceDialog } from '@/features/disk/FreeUpSpaceDialog';
import { ArchiveWorktreeDialog } from '@/features/sessions/ArchiveWorktreeDialog';
import { AutomationsRuntime } from '../features/automations/AutomationsRuntime';
import { LazyReviewPanel } from '../features/review/LazyReviewPanel';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import { useSessionsThreadList } from '../features/sessions/runtime/use-sessions-thread-list';
import { useSessionListRouter } from '../features/sessions/ws/use-session-list-router';
import { useOffloadRelease } from '../features/sessions/runtime/use-offload-release';
import { useStartNewSession } from '../features/sessions/new-thread/use-start-new-session';
import { useActiveIdentity } from '../features/sessions/use-active-identity';
import { useSyncActiveBases } from '../features/sessions/use-sync-active-bases';
import { useSettingsStore } from '../store/settings';
import { useUiPrefs, type SidebarView } from '../store/ui-prefs';
import { AppSidebar } from '../layout/AppSidebar';
import { ContentCard } from '../layout/ContentCard';
import { useSurfaceShortcuts } from '../layout/surface-navigation';
import { GraphiteEffect } from '../layout/GraphiteEffect';
import { useHeldPageFocus } from '../components/ui/page-focus';
import { SidebarToggle, TitleBar } from '../layout/TitleBar';
import { useReturnToChatsOnActivate } from '../layout/use-return-to-chats-on-activate';
import { useArrivingDraft } from '../features/sessions/new-thread/arriving-draft';
import { useColumnGuests } from '../features/sessions/new-thread/use-column-guests';
import { useCoordinatorSync } from '../features/projects/coordinator-sync';
import { useProjectChoices } from '../features/projects/project-choices';
import { useWorkerIndex } from '../features/sessions/runtime/use-worker-index';
import { useSessionNavigator } from '../features/side-chat/use-session-navigator';
import { ChatsSurface } from './ChatsSurface';
import { useOnScreenProjects } from './use-on-screen-projects';
import { useTrackConversationFocus } from './use-track-conversation-focus';
import { useShortcutDispatcher } from '../features/shortcuts/use-shortcut-dispatcher';
import { useIndexHintReveal } from '../features/shortcuts/index-hints';
import { useAppShortcutActions } from './use-app-shortcut-actions';
import { useSandboxWsRouter } from '../features/run/use-sandbox-ws-router';

const Dialogs = lazy(() => import('./Dialogs'));
const RequestToasts = lazy(() =>
  import('@/features/request-toasts/RequestToasts').then((m) => ({ default: m.RequestToasts })),
);
const CredentialRequestToasts = lazy(() =>
  import('@/features/credentials/CredentialRequestToasts').then((m) => ({ default: m.CredentialRequestToasts })),
);
const ResumeDeletes = lazy(() =>
  import('@/features/undo-delete/ResumeDeletes').then((m) => ({ default: m.ResumeDeletes })),
);
const OlderStoresNotice = lazy(() =>
  import('@/features/disk/OlderStoresNotice').then((m) => ({ default: m.OlderStoresNotice })),
);
const TaskResultToasts = lazy(() =>
  import('@/features/chat/orchestration/TaskResultToasts').then((m) => ({ default: m.TaskResultToasts })),
);
const TasksSurface = lazy(() => import('../features/tasks/TasksSurface').then((m) => ({ default: m.TasksSurface })));
const AutomationsSurface = lazy(() =>
  import('../features/automations/AutomationsSurface').then((m) => ({ default: m.AutomationsSurface })),
);
const AdvisorSurface = lazy(() =>
  import('../features/setup-advisor/AdvisorSurface').then((m) => ({ default: m.AdvisorSurface })),
);
const SettingsSurface = lazy(() =>
  import('../features/settings/SettingsSurface').then((m) => ({ default: m.SettingsSurface })),
);

const VIEW_TITLES: Record<Exclude<SidebarView, 'chats'>, { label: string; icon: LucideIcon }> = {
  tasks: { label: 'Tasks', icon: ListChecks },
  automations: { label: 'Automations', icon: BoltIcon },
  advisor: { label: 'Setup Advisor', icon: ScanSearch },
  settings: { label: 'Settings', icon: Settings },
};

/** The header of every view but the chats, whose surfaces bring their own. */
function AuxiliaryHeader({ slot }: { slot: (element: HTMLElement | null) => void }) {
  const view = useUiPrefs((s) => s.sidebarView);
  if (view === 'chats') return null;
  const { icon: Icon, label } = VIEW_TITLES[view];
  // An open automation puts its own icon and name here.
  const gives = view === 'automations' && 'group-has-[[data-slot=view-header-content]:not(:empty)]/view-header:sr-only';
  return (
    <header
      data-testid="view-header"
      data-drag-region
      className={cn(
        'group/view-header @container/view-header flex min-h-12 shrink-0 items-center gap-2 border-b border-(--pane-line) pr-3 pl-1',
        view === 'tasks' && 'flex-wrap py-1.5',
      )}
    >
      <SidebarToggle />
      <Icon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', gives)} />
      <h1 className={cn('min-w-0 text-sm font-semibold', gives)}>
        <FadeLabel>{view === 'settings' ? <SettingsTitle /> : label}</FadeLabel>
      </h1>
      <div ref={slot} data-slot="view-header-content" className="contents" />
    </header>
  );
}

/**
 * MainSurface — the body switch (D1): `sidebarView` picks the view, this renders
 * exactly that view's content into the ONE `SidebarInset` chat/tasks/
 * automations/advisor/settings all share. Only one of the five is ever
 * mounted, so `<SurfaceHost />` (chat — panes, terminals, a web
 * page) UNMOUNTS whenever a non-chat view is picked. That's safe because
 * chat's own state (controllers, layout) lives in stores, not this tree —
 * "hiding is not closing" — and a web page goes away with its `PageView`.
 * Switching back to Chats remounts `SurfaceHost`, which re-reads the same
 * stores and loads the page fresh.
 */
function MainSurface({ port }: { port: number }) {
  const view = useUiPrefs((s) => s.sidebarView);
  const settingsTab = useSettingsStore((s) => s.activeTab);
  if (view === 'chats') return <ChatsSurface />;
  return (
    <MfErrorBoundary part={VIEW_TITLES[view].label} resetKey={view === 'settings' ? settingsTab : view}>
      <Suspense fallback={null}>
        {view === 'tasks' && <TasksSurface />}
        {view === 'automations' && <AutomationsSurface />}
        {view === 'advisor' && <AdvisorSurface />}
        {view === 'settings' && <SettingsSurface port={port} />}
      </Suspense>
    </MfErrorBoundary>
  );
}

/**
 * The shell's subscribing hooks, hoisted out of RuntimeBody into a leaf that
 * renders nothing: thread-list reloads, chat switches and active-chat churn
 * re-render this alone, never the chrome RuntimeBody draws (title bar,
 * sidebar, the modal hosts). Mounted last so its effects still run after the
 * chrome's, as they did from RuntimeBody.
 */
function ShellRuntime({ port }: { port: number }) {
  useSessionListRouter();
  // Idle whole-chat offload (#178): releases a chat's controller/thread subtree
  // on chat.offloaded, deferring while it's on screen. Beside useSessionListRouter
  // for the same reason (needs the live thread list under the provider).
  useOffloadRelease();
  useSandboxWsRouter();
  // The app's ONE keydown listener — every app chord dispatches through it.
  useShortcutDispatcher();
  useSurfaceShortcuts();
  useTrackConversationFocus();
  // Hold ⌘ (Ctrl off-mac) to reveal which number each session tab answers to.
  useIndexHintReveal();
  // D3: a session activation (tab click, ⌘N, a task/automation's "open
  // session", a toast deep-link) brings Chats back, whatever view was
  // showing.
  useReturnToChatsOnActivate();
  useColumnGuests();
  useWorkerIndex();
  useProjectChoices(port);
  useCoordinatorSync();
  useArrivingDraft();

  useSessionNavigator(port);

  // ⌘N, ⌘K, ⌘⇧R, ⌘,, ⌘B and ⌘/ — the chords whose owner is the always-mounted
  // shell. ⌘N resolves the same target as every other "+" entry point (pill →
  // active session's project → none) and opens the draft there.
  const homeNavigation = useHome();
  useNavShortcut('app.home', () => void homeNavigation.open());
  useAppShortcutActions({ onNewSession: useStartNewSession() });

  const identity = useActiveIdentity();
  useOnScreenProjects(identity.projectId);
  useSyncActiveBases(port, identity);

  return null;
}

function WindowSidebar() {
  return (
    <div data-window-sidebar className="flex shrink-0 flex-col bg-sidebar">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <AppSidebar />
      </div>
    </div>
  );
}

function RuntimeBody({ port }: { port: number }) {
  const sidebarVisible = useUiPrefs((s) => s.sidebarVisible);
  const setSidebarVisible = useUiPrefs((s) => s.setSidebarVisible);
  const sidebarWidth = useUiPrefs((s) => s.sidebarWidth);
  const setSidebarWidth = useUiPrefs((s) => s.setSidebarWidth);
  const painted = useAfterFirstPaint();
  const [viewHeader, setViewHeader] = useState<HTMLElement | null>(null);
  useHeldPageFocus();

  return (
    <SidebarProvider
      data-testid="app-shell-root"
      open={sidebarVisible}
      onOpenChange={setSidebarVisible}
      defaultWidth={sidebarWidth}
      onWidthChange={setSidebarWidth}
      className="min-h-0 flex-1 flex-col overflow-hidden bg-sidebar"
    >
      <GraphiteEffect />
      {painted && (
        <Suspense key={port} fallback={null}>
          <RequestToasts port={port} />
          <TaskResultToasts port={port} />
          <ResumeDeletes />
          <OlderStoresNotice port={port} />
          <CredentialRequestToasts />
        </Suspense>
      )}
      <div className="flex min-h-0 flex-1">
        <WindowSidebar />
        <ContentCard>
          <SidebarInset data-testid="main-surface-shell" className="overflow-hidden">
            <AuxiliaryHeader slot={setViewHeader} />
            <ViewHeaderSlot.Provider value={viewHeader}>
              <MainSurface port={port} />
            </ViewHeaderSlot.Provider>
          </SidebarInset>
        </ContentCard>
      </div>
      <VoiceHost />

      <LazyReviewPanel />
      <TasksModalHost port={port} />
      <KeptFormsOutlet />
      <AutomationsHost />
      <ArchiveWorktreeDialog />
      <FreeUpSpaceDialog />
      {!inProjectWorkspace() && <AutomationsRuntime />}
      <Suspense fallback={null}>
        <Dialogs port={port} />
      </Suspense>
      <WorkerHost />
      <CloudSync />
      <WorkerLinks port={port} />
      <ReleaseForks />
      <BranchHost />
      <MoveHost />
      <WorkerSetupHost />
      <InvitationLinkHost />
      <BannerHost />
      <QuitQuestion />
      <SelectedTextHost />
      <SharedArtifactHost />
      <ShellRuntime port={port} />
    </SidebarProvider>
  );
}

export function AppShell({ port }: { port: number }) {
  const runtime = useSessionsThreadList();

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TaskSessionIndex port={port}>
        <RuntimeBody port={port} />
      </TaskSessionIndex>
    </AssistantRuntimeProvider>
  );
}
