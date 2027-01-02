/** The session list and an open session, over the real stores and fake workers. Mocks native modules only. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Alert, AppState } from 'react-native';
import { afterEach, beforeEach, vi, type MockInstance } from 'vitest';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', async (original) => {
  const Icon = () => null;
  const more = ['PlayCircle', 'FileText', 'Pin', 'PinOff', 'ListChecks', 'ChevronDown', 'Timer', 'Trash2', 'Pencil'];
  return { ...(await original<object>()), ...Object.fromEntries(more.map((name) => [name, Icon])) };
});
vi.mock('react-native', async (original) => ({ ...(await original<object>()), RefreshControl: () => null }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  default: ({ children, renderRightActions }: { children: ReactNode; renderRightActions: () => ReactNode }) => (
    <div>
      {children}
      {renderRightActions()}
    </div>
  ),
}));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('expo/fetch', () => ({}));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children: ReactNode }) => children }));
const nav = vi.hoisted(() => ({ push: vi.fn(), dismissTo: vi.fn(), canGoBack: () => true, back: vi.fn() }));
vi.mock('expo-router', () => ({ router: nav, usePathname: () => '/chat', useIsFocused: () => true }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => 'pairing' }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../../chat/ChatWorktreeLine', () => ({ ChatWorktreeLine: () => null }));
vi.mock('../NewSessionSheet', () => ({ NewSessionSheet: () => null }));
vi.mock('../RenameSessionSheet', () => ({ RenameSessionSheet: () => null }));
vi.mock('../../daemon/DaemonSelectorCard', () => ({ DaemonSelectorCard: () => null }));
vi.mock('../../daemon/DaemonSheet', () => ({ DaemonSheet: () => null }));
vi.mock('../../daemon/AddServerSheet', () => ({ AddServerSheet: () => null }));
vi.mock('../../daemon/RenameSheet', () => ({ RenameSheet: () => null }));
vi.mock('../../daemon/RepairSheet', () => ({ RepairSheet: () => null }));
vi.mock('../../daemon/RemoveConfirm', () => ({ confirmRemoveServer: vi.fn() }));
vi.mock('../../../lib/shared-bots/directory', () => ({
  useSharedDirectory: (pick: (state: { projects: [] }) => unknown) => pick({ projects: [] }),
}));
vi.mock('../../../lib/push-registration', () => ({ keepPushRegistered: () => () => {} }));

import SessionsScreen from '../../../app/(tabs)/sessions';
import { useAppInit } from '../../../hooks/useAppInit';
import { FakeWorker, pairWith, workerChat } from '../../../lib/__tests__/fake-worker';
import { emptyChatsState, useChatsStore } from '../../../store/chats';
import { useToastStore } from '../../../store/toast';
import { ChatHeader } from '../../chat/ChatHeader';
import { ToastHost } from '../../ui/toast';
import { ArchiveWorktreeSheet } from '../ArchiveWorktreeSheet';

export let worker: FakeWorker;
export let other: FakeWorker;
export let alert: MockInstance<typeof Alert.alert>;

function OpenSession({ id }: { id: string }) {
  const chat = useChatsStore((s) => s.chats.find((item) => item.id === id));
  return chat ? <ChatHeader chat={chat} isWorking={false} /> : null;
}
function App({ open }: { open?: string }) {
  useAppInit();
  return (
    <>
      <SessionsScreen />
      {open && <OpenSession id={open} />}
      <ArchiveWorktreeSheet />
      <ToastHost />
    </>
  );
}

export const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
export const appState = (state: string) =>
  act(async () => (AppState as unknown as { emit(s: string): void }).emit(state));
export const row = (id: string) => screen.queryByTestId(`session-row-${id}`);
export const archives = () => worker.changes.filter((change) => change.includes('/archive'));
export const stored = (id: string) => worker.chats.find((chat) => chat.id === id);
let height = 0;
/** Each swipe is at a height of its own, so that two in a row are no double tap. */
export const swipe = (id: string) =>
  fireEvent.click(screen.getByTestId(`session-row-${id}-archive`), { clientY: (height += 60) });
export const press = async (name: string) => {
  fireEvent.click(screen.getByText(name));
  await pass(0);
};

export async function start(chats: ReturnType<typeof workerChat>[], open?: string) {
  worker.chats = chats;
  if (open) useChatsStore.setState({ focusedChatId: open });
  render(<App open={open} />);
  await pass(300);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  useChatsStore.setState(emptyChatsState());
  useToastStore.setState(useToastStore.getInitialState(), true);
  worker = new FakeWorker('studio');
  other = new FakeWorker('den');
  pairWith(worker, other);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The last "Archive" on the page is the menu's: the rows behind it have theirs. */
export function archiveFromScreen() {
  fireEvent.click(screen.getByRole('button', { name: 'Session menu' }));
  fireEvent.click(screen.getAllByText('Archive').at(-1)!);
}
/** Answers the question that is open. */
export const answer = async (name: string) => {
  await act(async () => alert.mock.calls.at(-1)![2]!.find(({ text }) => text === name)!.onPress!());
  await pass(0);
};
export const sideChat = workerChat('aside', { temporary: true, parentChatId: 'Plans' });

export { nav };
