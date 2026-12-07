import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Chat, DisplayMessage } from '@qlan-ro/mainframe-types';
import ChatScreen from '../../../app/chat/[chatId]';
import { useChatsStore } from '../../../store/chats';

const { route, composer, header } = vi.hoisted(() => ({
  route: vi.fn(),
  composer: vi.fn(),
  header: vi.fn(() => null),
}));

vi.mock('expo-secure-store', () => ({}));
vi.mock('expo-crypto', () => ({}));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));

vi.mock('expo-router', () => ({ router: {}, useFocusEffect: vi.fn(), useLocalSearchParams: route }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/api', () => ({}));
vi.mock('../../../lib/daemon-client', () => ({ daemonClient: {} }));
vi.mock('../../../lib/acp/sessions', () => ({ detachChatSession: vi.fn() }));
vi.mock('../../../lib/fork-chat', () => ({ canForkChat: () => false }));
vi.mock('../../../lib/send-message', () => ({}));
vi.mock('../../../lib/queued-messages', () => ({}));
vi.mock('../composer/config-api', () => ({}));
vi.mock('../ChatWorktreeLine', () => ({ ChatWorktreeLine: header }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-blur', () => ({
  BlurView: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('lucide-react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Play: () => null,
  Search: () => null,
}));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo', () => ({ requireOptionalNativeModule: () => ({}) }));
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => children,
  Keyboard: { addListener: () => ({ remove: () => {} }) },
}));
vi.mock('../composer/ComposerToolbar', () => ({ ComposerToolbar: () => null }));
vi.mock('../AttachmentSheet', () => ({ AttachmentSheet: () => null }));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../composer/ComposerSheets', () => ({ ComposerSheets: () => null }));
vi.mock('../composer/PasteInputWrapper', () => ({ PasteInputWrapper: () => null }));
vi.mock('../composer/useComposerConfig', () => ({ useComposerConfig: () => ({}) }));
vi.mock('../../../hooks/useContextPicker', () => ({ useContextPicker: () => ({}) }));
vi.mock('../../../gallery/transcript-bench/probe', () => ({
  transcriptBenchEnabled: true,
  transcriptProbe: { current: { composer } },
}));
vi.mock('../ChatFindBar', () => ({ ChatFindBar: () => null }));
vi.mock('../MessageList', () => ({
  MessageList: ({ messages }: { messages: DisplayMessage[] }) => <div>{messages.at(-1)?.id}</div>,
}));
vi.mock('../ChatQuotaPill', () => ({ ChatQuotaPill: () => null }));
vi.mock('../ChatLoadError', () => ({ ChatLoadError: () => null }));
vi.mock('../PermissionCardRouter', () => ({ PermissionCardRouter: () => null }));
vi.mock('../DelegatedTasksBar', () => ({ DelegatedTasksBar: () => null }));
vi.mock('../AgentOutboxChip', () => ({ AgentOutboxChip: () => null }));
vi.mock('../ReadOnlyFooter', () => ({ ReadOnlyFooter: () => null }));
vi.mock('../composer/QueueResume', () => ({ QueueResume: () => null }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));

it('publishes transcript updates without rendering the route, header, or composer', () => {
  const chatId = 'streaming-chat';
  route.mockReturnValue({ chatId });
  const initial = useChatsStore.getState().messages;
  const { unmount } = render(<ChatScreen />);
  expect(header).toHaveBeenCalled();
  expect(composer).toHaveBeenCalled();
  route.mockClear();
  composer.mockClear();
  header.mockClear();

  try {
    const message: DisplayMessage = {
      id: 'streamed-reply',
      chatId,
      type: 'assistant',
      content: [],
      timestamp: '2026-12-01T00:00:00Z',
    };
    act(() => useChatsStore.setState({ messages: new Map([[chatId, [message]]]) }));

    expect(screen.getByText('streamed-reply')).toBeInTheDocument();
    expect(route).toHaveBeenCalledTimes(0);
    expect(composer).toHaveBeenCalledTimes(0);
    expect(header).toHaveBeenCalledTimes(0);
  } finally {
    unmount();
    useChatsStore.setState({ messages: initial });
  }
});

const initialChats = useChatsStore.getState().chats;

afterEach(() => {
  useChatsStore.setState({ chats: initialChats });
});

it('updates the header without rendering the composer when chat metadata changes', () => {
  const chat = { id: 'metadata-chat', title: 'Inventory' } as Chat;
  route.mockReturnValue({ chatId: chat.id });
  useChatsStore.setState({ chats: [chat] });
  const { unmount } = render(<ChatScreen />);
  expect(composer).toHaveBeenCalled();
  composer.mockClear();

  try {
    act(() => useChatsStore.setState({ chats: [{ ...chat, title: 'Inventory review' }] }));
    expect(screen.getByText('Inventory review')).toBeInTheDocument();
    expect(composer).toHaveBeenCalledTimes(0);
  } finally {
    unmount();
  }
});
