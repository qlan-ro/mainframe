import { lazy, Suspense, useEffect } from 'react';
import { useSessionTabShortcuts } from '@/features/session-tabs/use-session-tab-shortcuts';
import { useSessionTabsSync } from '@/features/session-tabs/use-session-tabs-sync';
import { AssistantRuntimeProvider, useAui } from '@assistant-ui/react';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { DirectoryPickerModal } from '@/features/files/DirectoryPickerModal';
import { FindInPathModal } from '@/features/files/FindInPathModal';
import { SpotlightPalette } from '@/features/palette/SpotlightPalette';
import { ArchiveWorktreeDialog } from '@/features/sessions/ArchiveWorktreeDialog';
import { TagPopoverHost } from '@/features/sessions/TagPopoverHost';
import { FilePickerDialog } from '../features/files/FilePickerDialog';
import { TasksModalHost } from '../features/tasks/TasksModalHost';
import { AutomationsHost } from '../features/automations/AutomationsHost';
import { AutomationsRuntime } from '../features/automations/AutomationsRuntime';
import { ConfirmDialogHost } from '../components/overlays/ConfirmDialogHost';
import { LazyReviewPanel } from '../features/review/LazyReviewPanel';
import { TutorialOverlay } from '../features/tour/TutorialOverlay';
import { useFirstRunTour } from '../features/tour/use-first-run-tour';
import { ShortcutsCheatSheet } from '../features/shortcuts/ShortcutsCheatSheet';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { useSessionsThreadList } from '../features/sessions/runtime/use-sessions-thread-list';
import { useSessionListRouter } from '../features/sessions/ws/use-session-list-router';
import { useOffloadRelease } from '../features/sessions/runtime/use-offload-release';
import { useStartNewSession } from '../features/sessions/new-thread/use-start-new-session';
import { useActiveIdentity } from '../features/sessions/use-active-identity';
import { useActiveBasesStore } from '../store/active-bases-store';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { activeLaunchScope } from '../lib/launch-scope';
import { useUiPrefs } from '../store/ui-prefs';
import { AppSidebar } from '../layout/AppSidebar';
import { ContentCard } from '../layout/ContentCard';
import { NavRail } from '../layout/NavRail';
import { useSurfaceShortcuts } from '../layout/surface-navigation';
import { SurfaceHost } from '../layout/SurfaceHost';
import { GraphiteEffect } from '../layout/GraphiteEffect';
import { ShowSidebar, TitleBar } from '../layout/TitleBar';
import { useReturnToChatsOnActivate } from '../layout/use-return-to-chats-on-activate';
import { setSessionNavigator } from '../lib/session-nav';
import { getChat } from '../lib/api/chats';
import { navigateToSession } from '../features/side-chat/navigate-to-session';
import { useTrackConversationFocus } from './use-track-conversation-focus';
import { useShortcutDispatcher } from '../features/shortcuts/use-shortcut-dispatcher';
import { useIndexHintReveal } from '../features/shortcuts/index-hints';
import { useAppShortcutActions } from './use-app-shortcut-actions';
import { useSandboxWsRouter } from '../features/run/use-sandbox-ws-router';

const RequestToasts = lazy(() =>
  import('@/features/request-toasts/RequestToasts').then((m) => ({ default: m.RequestToasts })),
);
const TaskResultToasts = lazy(() =>
  import('@/features/chat/orchestration/TaskResultToasts').then((m) => ({ default: m.TaskResultToasts })),
);
const SidebarUsage = lazy(() => import('@/features/quota/SidebarUsage').then((m) => ({ default: m.SidebarUsage })));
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

/**
 * MainSurface — the body switch (D1): the rail picks the view, this renders
 * exactly that view's content into the ONE `SidebarInset` chat/tasks/
 * automations/advisor/settings all share. Only one of the five is ever
 * mounted, so `<SurfaceHost />` (chat — panes, terminals, a native preview
 * webview) UNMOUNTS whenever a non-chat view is picked. That's safe because
 * chat's own state (controllers, layout) lives in stores, not this tree —
 * "hiding is not closing" — and the preview webview's own unmount effect
 * (`useWebviewMount`) tears the native child webview down on unmount, so it
 * never floats above the Kanban board or any other view. Switching back to
 * Chats remounts `SurfaceHost`, which re-reads the same stores and re-mounts
 * the webview fresh.
 */
function AuxiliaryHeader() {
  const view = useUiPrefs((s) => s.sidebarView);
  return view === 'chats' ? null : (
    <header data-drag-region className="flex h-12 shrink-0 items-center border-b border-(--pane-line)">
      <ShowSidebar />
    </header>
  );
}

function ChatsSurface() {
  useSessionTabsSync();
  useSessionTabShortcuts();
  return <SurfaceHost />;
}

function MainSurface({ port }: { port: number }) {
  const view = useUiPrefs((s) => s.sidebarView);
  if (view === 'chats') return <ChatsSurface />;
  return (
    <Suspense fallback={null}>
      {view === 'tasks' && <TasksSurface />}
      {view === 'automations' && <AutomationsSurface />}
      {view === 'advisor' && <AdvisorSurface />}
      {view === 'settings' && <SettingsSurface port={port} />}
    </Suspense>
  );
}

/**
 * The shell's subscribing hooks, hoisted out of RuntimeBody into a leaf that
 * renders nothing: thread-list reloads, chat switches and active-chat churn
 * re-render this alone, never the chrome RuntimeBody draws (title bar, rail,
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
  // session", a toast deep-link) brings Chats back, whatever view the rail
  // was on.
  useReturnToChatsOnActivate();

  const aui = useAui();
  useEffect(() => {
    setSessionNavigator((chatId) => {
      void navigateToSession(chatId, {
        switchToThread: (id) => aui.threads.switchToThread(id),
        getChat: (id) => getChat(port, id),
      });
    });
    return () => setSessionNavigator(null);
  }, [aui, port]);

  // ⌘N, ⌘K, ⌘⇧R, ⌘,, ⌘B and ⌘/ — the chords whose owner is the always-mounted
  // shell. ⌘N resolves the same target as every other "+" entry point (pill →
  // active session's project → none) and opens the draft there.
  useAppShortcutActions({ onNewSession: useStartNewSession() });

  const { worktreePath, projectPath, projectId, chatId } = useActiveIdentity();
  const daemonId = getActiveDaemon().id;

  // Sync the active bases into the store so the intent subscriber (outside React)
  // can normalize open-file path flavors to a canonical relative key (F1 fix).
  const setActiveBases = useActiveBasesStore((s) => s.setActiveBases);
  useEffect(() => {
    setActiveBases(
      { worktreePath, projectPath },
      activeLaunchScope(projectId, worktreePath, projectPath),
      projectId ? { projectId, chatId, daemonId, port } : null,
    );
  }, [projectId, chatId, daemonId, port, worktreePath, projectPath, setActiveBases]);

  return null;
}

function FirstRunTour() {
  return useFirstRunTour() ? <TutorialOverlay /> : null;
}

function WindowSidebar() {
  const open = useUiPrefs((s) => s.sidebarVisible);
  const painted = useAfterFirstPaint();
  return (
    <div data-window-sidebar className="flex shrink-0 flex-col bg-sidebar">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <NavRail />
        <AppSidebar />
      </div>
      {open && painted && (
        <Suspense fallback={null}>
          <SidebarUsage />
        </Suspense>
      )}
    </div>
  );
}

function RuntimeBody({ port }: { port: number }) {
  const sidebarVisible = useUiPrefs((s) => s.sidebarVisible);
  const setSidebarVisible = useUiPrefs((s) => s.setSidebarVisible);
  const sidebarWidth = useUiPrefs((s) => s.sidebarWidth);
  const setSidebarWidth = useUiPrefs((s) => s.setSidebarWidth);
  const painted = useAfterFirstPaint();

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
        <Suspense fallback={null}>
          <RequestToasts key={port} port={port} />
          <TaskResultToasts key={port} port={port} />
        </Suspense>
      )}
      <div className="flex min-h-0 flex-1">
        <WindowSidebar />
        <ContentCard>
          <SidebarInset data-testid="main-surface-shell" className="overflow-hidden">
            <AuxiliaryHeader />
            <MainSurface port={port} />
          </SidebarInset>
        </ContentCard>
      </div>

      {/* Single app-wide outlets driven by their bridges/stores */}
      <ArchiveWorktreeDialog />
      <FilePickerDialog />
      <SpotlightPalette />
      <FindInPathModal />
      <DirectoryPickerModal />
      <LazyReviewPanel />
      <TagPopoverHost port={port} />
      <TasksModalHost port={port} />
      <AutomationsRuntime />
      <AutomationsHost />
      <ConfirmDialogHost />
      <ShortcutsCheatSheet />
      <FirstRunTour />
      <ShellRuntime port={port} />
    </SidebarProvider>
  );
}

export function AppShell({ port }: { port: number }) {
  const runtime = useSessionsThreadList();

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <RuntimeBody port={port} />
    </AssistantRuntimeProvider>
  );
}
