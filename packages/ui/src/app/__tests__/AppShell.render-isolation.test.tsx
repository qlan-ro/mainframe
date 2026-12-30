/**
 * The shell's subscribing hooks churn on every thread-list reload and chat switch. They live in a
 * leaf that renders nothing, so that churn must never re-render the chrome around it. Every chrome
 * module here is a render-counting stub, and the hooks subscribe to one store the test bumps.
 */
import { act, render, screen } from '@testing-library/react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

const { renders, churn, counted, broken } = vi.hoisted(() => {
  const renders = new Map<string, number>();
  const broken = new Set<string>();
  const listeners = new Set<() => void>();
  let version = 0;
  const churn = {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: () => version,
    bump: () => {
      version += 1;
      listeners.forEach((listener) => listener());
    },
  };
  const counted =
    (name: string) =>
    ({ children }: { children?: ReactNode }) => {
      if (broken.has(name)) throw new Error('odd value');
      renders.set(name, (renders.get(name) ?? 0) + 1);
      return <>{children}</>;
    };
  return { renders, churn, counted, broken };
});

/** A shell hook that re-runs whenever the test store moves. */
function useChurn(name: string) {
  renders.set(name, (renders.get(name) ?? 0) + 1);
  useSyncExternalStore(churn.subscribe, churn.get);
}

vi.mock('../../features/sessions/runtime/use-thread-items', () => ({
  useThreadItems: () => {
    useChurn('thread-items');
    return [];
  },
}));
vi.mock('@assistant-ui/react', () => ({
  AssistantRuntimeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAui: () => ({ threads: { switchToThread: vi.fn() } }),
}));

vi.mock('../../features/sessions/runtime/use-sessions-thread-list', () => ({ useSessionsThreadList: () => ({}) }));
vi.mock('../../features/sessions/ws/use-session-list-router', () => ({
  useSessionListRouter: () => useChurn('useSessionListRouter'),
}));
vi.mock('../../features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => {
    useChurn('useActiveIdentity');
    return { projectName: 'Alpha', projectId: 'proj-a', isWorktree: false, noProject: false };
  },
}));
vi.mock('../../layout/use-return-to-chats-on-activate', () => ({
  useReturnToChatsOnActivate: () => useChurn('useReturnToChatsOnActivate'),
}));
vi.mock('../../features/sessions/new-thread/use-column-guests', () => ({
  useColumnGuests: () => useChurn('useColumnGuests'),
}));
vi.mock('../../features/sessions/runtime/use-worker-index', () => ({
  useWorkerIndex: () => useChurn('useWorkerIndex'),
}));
vi.mock('../../features/projects/coordinator-sync', () => ({
  useCoordinatorSync: () => useChurn('useCoordinatorSync'),
}));
vi.mock('../../features/sessions/new-thread/arriving-draft', () => ({
  useArrivingDraft: () => useChurn('useArrivingDraft'),
}));
vi.mock('../../features/sessions/runtime/use-offload-release', () => ({ useOffloadRelease: () => undefined }));
vi.mock('../../features/sessions/new-thread/use-start-new-session', () => ({ useStartNewSession: () => () => {} }));
vi.mock('../../features/tour/use-first-run-tour', () => ({ useFirstRunTour: () => false }));
vi.mock('../../features/shortcuts/use-shortcut-dispatcher', () => ({ useShortcutDispatcher: () => undefined }));
vi.mock('../../features/shortcuts/index-hints', async (original) => ({
  ...(await original<object>()),
  useIndexHintReveal: () => undefined,
}));
vi.mock('../../features/projects/use-home', () => ({ useHome: () => ({ open: vi.fn() }) }));
vi.mock('../use-app-shortcut-actions', () => ({ useAppShortcutActions: () => undefined }));
vi.mock('../../features/run/use-sandbox-ws-router', () => ({ useSandboxWsRouter: () => undefined }));

vi.mock('../../layout/TitleBar', () => ({ TitleBar: counted('TitleBar'), SidebarToggle: () => null }));
vi.mock('../../features/daemon/WorkerHost', () => ({ WorkerHost: counted('WorkerHost') }));
vi.mock('../../layout/AppSidebar', () => ({ AppSidebar: counted('AppSidebar') }));
vi.mock('../../layout/ContentCard', () => ({ ContentCard: counted('ContentCard') }));
vi.mock('@/features/recent-chats/use-recent-chats', () => ({ useRecentChatNavigation: () => {} }));
vi.mock('@/features/terminal/use-waiting-terminals', () => ({ useWaitingTerminals: () => {} }));
vi.mock('../../layout/SurfaceHost', () => ({ SurfaceHost: counted('SurfaceHost') }));
vi.mock('@/features/files/DirectoryPickerModal', () => ({ DirectoryPickerModal: counted('DirectoryPickerModal') }));
vi.mock('@/features/palette/SpotlightPalette', () => ({ SpotlightPalette: counted('SpotlightPalette') }));
vi.mock('@/features/request-toasts/RequestToasts', () => ({ RequestToasts: () => null }));
vi.mock('@/features/chat/orchestration/TaskResultToasts', () => ({ TaskResultToasts: () => null }));
vi.mock('@/features/sessions/ArchiveWorktreeDialog', () => ({
  ArchiveWorktreeDialog: counted('ArchiveWorktreeDialog'),
}));
vi.mock('@/features/sessions/TagPopoverHost', () => ({ TagPopoverHost: counted('TagPopoverHost') }));
vi.mock('../../features/worker-setup/WorkerSetupHost', () => ({ WorkerSetupHost: counted('WorkerSetupHost') }));
vi.mock('../../features/quit/QuitQuestion', () => ({ QuitQuestion: counted('QuitQuestion') }));
vi.mock('../../features/sessions/new-thread/SelectedTextHost', () => ({
  SelectedTextHost: counted('SelectedTextHost'),
}));
vi.mock('../../features/banners/BannerHost', () => ({ BannerHost: counted('BannerHost') }));
vi.mock('../../features/cloud/InvitationLinkHost', () => ({ InvitationLinkHost: counted('InvitationLinkHost') }));
vi.mock('../../features/tasks/TasksModalHost', () => ({ TasksModalHost: counted('TasksModalHost') }));
vi.mock('../../features/tasks/TasksSurface', () => ({ TasksSurface: counted('TasksSurface') }));
vi.mock('../../features/automations/AutomationsHost', () => ({ AutomationsHost: counted('AutomationsHost') }));
vi.mock('../../features/automations/AutomationsRuntime', () => ({ AutomationsRuntime: counted('AutomationsRuntime') }));
vi.mock('../../features/automations/AutomationsSurface', () => ({ AutomationsSurface: counted('AutomationsSurface') }));
vi.mock('../../features/setup-advisor/AdvisorSurface', () => ({ AdvisorSurface: counted('AdvisorSurface') }));
vi.mock('../../features/settings/SettingsSurface', () => ({ SettingsSurface: counted('SettingsSurface') }));
vi.mock('../../components/overlays/ConfirmDialogHost', () => ({ ConfirmDialogHost: counted('ConfirmDialogHost') }));
vi.mock('../../features/review/LazyReviewPanel', () => ({ LazyReviewPanel: counted('ReviewPanel') }));
vi.mock('../../features/tour/TutorialOverlay', () => ({ TutorialOverlay: counted('TutorialOverlay') }));
vi.mock('../../features/shortcuts/ShortcutsCheatSheet', () => ({
  ShortcutsCheatSheet: counted('ShortcutsCheatSheet'),
}));

import { conversationProps, heldConversation } from '@/lib/conversation-focus';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';
import { AppShell } from '../AppShell';

const CHROME = [
  'TitleBar',
  'WorkerHost',
  'AppSidebar',
  'ContentCard',
  'SurfaceHost',
  'ArchiveWorktreeDialog',
  'SpotlightPalette',
  'DirectoryPickerModal',
  'ReviewPanel',
  'TagPopoverHost',
  'TasksModalHost',
  'AutomationsRuntime',
  'AutomationsHost',
  'ConfirmDialogHost',
  'ShortcutsCheatSheet',
];

it('shell hook churn re-renders the hook leaf, never the chrome', async () => {
  render(<AppShell port={31415} />);
  await act(async () => vi.dynamicImportSettled());
  for (const name of CHROME) expect(renders.get(name), name).toBeGreaterThan(0);
  const before = new Map(renders);

  for (let i = 0; i < 5; i++) act(() => churn.bump());

  for (const name of CHROME) expect(renders.get(name), name).toBe(before.get(name));
  expect(renders.get('useSessionListRouter')).toBe(before.get('useSessionListRouter')! + 5);
  expect(renders.get('useActiveIdentity')).toBe(before.get('useActiveIdentity')! + 5);
});

it('follows the focus out of a conversation, for ⌘.', () => {
  render(
    <>
      <AppShell port={31415} />
      <button {...conversationProps('chat-1')}>chat</button>
      <button>settings</button>
    </>,
  );
  act(() => screen.getByText('chat').focus());
  expect(heldConversation()).toBe('chat-1');
  act(() => screen.getByText('settings').focus());
  expect(heldConversation()).toBeNull();
});

it('keeps a fault in Settings to its page, and gives the next page a fresh try', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  broken.add('SettingsSurface');
  useSettingsStore.setState({ activeTab: 'general' });
  useUiPrefs.setState({ sidebarView: 'settings' });
  render(<AppShell port={31415} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t show Settings');
  expect(screen.getByTestId('view-header')).toBeInTheDocument();
  broken.clear();
  act(() => useSettingsStore.setState({ activeTab: 'history' }));
  expect(screen.queryByRole('alert')).toBeNull();
});
