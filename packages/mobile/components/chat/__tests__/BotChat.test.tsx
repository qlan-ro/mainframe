import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import { useProjectsStore } from '../../../store/projects';
import { OpenedConversation } from '../../conversations/OpenedConversation';
import { ChatBot } from '../chat-bot';
import { ChatHeader } from '../ChatHeader';
import { Composer } from '../Composer';

vi.mock('expo-router', () => ({ router: {}, usePathname: () => '/chat/c1', useFocusEffect: () => undefined }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../composer/useComposerImages', () => ({ useComposerImages: () => ({}) }));
vi.mock('../composer/PasteInputWrapper', () => ({
  PasteInputWrapper: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('../../../lib/upload-picture', () => ({ uploadPicture: vi.fn() }));
vi.mock('../../../lib/api', () => ({}));
vi.mock('../../../hooks/useContextPicker', () => ({ useContextPicker: () => ({ isOpen: false }) }));
vi.mock('../composer/useTuningDefaults', () => ({ useTuningDefaults: () => undefined }));
vi.mock('../composer/useProviderSwitchSupport', () => ({ useProviderSwitchSupport: () => false }));
vi.mock('../composer/useConfigSetters', () => ({ useConfigSetters: () => ({}) }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));

const chat = { id: 'c1', projectId: 'p1', adapterId: 'claude', status: 'active', title: 'Coordinator' } as Chat;

function BotChat({ readOnly = false }) {
  return (
    <ChatBot.Provider value={{ name: 'Coordinator', face: 'dash' }}>
      <ChatHeader chat={chat} isWorking={false} readOnly={readOnly} onSearch={() => undefined} />
      {!readOnly && <Composer shared chatId="c1" draftKey="w:c1" onSend={() => undefined} />}
    </ChatBot.Provider>
  );
}

it.each<[string, ReturnType<typeof BotChat>]>([
  ['Sessions', <BotChat key="list" />],
  [
    'Projects',
    <OpenedConversation.Provider key="opened" value={{ subtitle: 'Studio', project: 'Garden' }}>
      <BotChat />
    </OpenedConversation.Provider>,
  ],
])('says whose bot it is over its chat, opened from %s', (from, chat) => {
  useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Northwind' } as Project] });
  render(chat);
  const project = from === 'Sessions' ? 'Northwind' : 'Garden';
  expect(screen.getByRole('button', { name: `${project} / Coordinator, menu` })).toHaveTextContent(
    `${project}/Coordinator`,
  );
  expect(screen.getByTestId('bot-face-dash')).toBeVisible();
  useProjectsStore.setState({ projects: [] });
});

it('keeps a bot’s model and permissions behind its name, and out of its message box', () => {
  render(<BotChat />);
  expect(screen.getByPlaceholderText('Message Coordinator')).toBeVisible();
  expect(screen.queryByTestId('composer-chip-model')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Coordinator, menu' }));
  expect(screen.getByTestId('menu-row-Find in chat')).toBeVisible();
  fireEvent.click(screen.getByTestId('menu-row-Permissions'));
  expect(screen.getByText('Permission mode')).toBeVisible();
});

it('offers no settings in a bot’s chat that takes no message', () => {
  render(<BotChat readOnly />);
  fireEvent.click(screen.getByRole('button', { name: 'Coordinator, menu' }));
  expect(screen.getByTestId('menu-row-Find in chat')).toBeVisible();
  expect(screen.queryByTestId(/^menu-row-(Model|Permissions)/)).toBeNull();
});
