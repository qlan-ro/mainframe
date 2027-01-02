import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { embedPageCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { setComposerQuote } from '../../../store/composer-quote';
import { useToastStore } from '../../../store/toast';
import { EmbeddedChat } from './EmbeddedChat';
import { useTranscriptPages } from './useTranscriptPages';

type Leave = (leaving: { data: { action: { type: string } }; repeat: () => void }) => void;
const mocks = vi.hoisted(() => ({
  inject: vi.fn(),
  receive: (_event: object) => {},
  leave: undefined as Leave | undefined,
}));

vi.mock('./PushedRequestCard', () => ({ PushedRequestCard: () => null }));
vi.mock('../NotifyCard', () => ({ NotifyCard: () => null }));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-router', () => ({
  useFocusEffect: () => undefined,
  useIsFocused: () => true,
  usePreventRemove: (prevent: boolean, leave: Leave) => {
    mocks.leave = prevent ? leave : undefined;
  },
}));
vi.mock('react-native-teleport', () => ({ PortalHost: () => null }));
const chat = { id: 'garden', title: 'Move the exports to the queue' };
vi.mock('../../../store/chats', () => ({
  useChatsStore: (select: (state: object) => unknown) => select({ chats: [chat] }),
}));
vi.mock('../../../lib/api', () => ({}));
vi.mock('../../../hooks/useFollowMove', () => ({ useFollowMove: () => undefined }));
vi.mock('../../../hooks/useChatStanding', () => ({ useChatStanding: () => ({}) }));
vi.mock('../../../hooks/useChatComputer', () => ({ useChatComputer: () => ({ notice: null }) }));
vi.mock('../../../hooks/useTaskResultToasts', () => ({ useTaskResultToasts: () => undefined }));
vi.mock('./ReadOnlyChat', () => ({ ReadOnlyChat: () => null }));
vi.mock('../ActiveTasksStrip', () => ({ ActiveTasksStrip: () => null }));
vi.mock('../AgentOutboxChip', () => ({ AgentOutboxChip: () => null }));
vi.mock('../ChatQuotaPill', () => ({ ChatQuotaPill: () => null }));
vi.mock('../ChatHeader', () => ({ ChatHeader: () => <h1>{chat.title}</h1> }));
vi.mock('../../ui/spin', () => ({ Spin: () => <span>Spinner</span> }));
vi.mock('./EmbeddedComposer', () => ({ EmbeddedComposer: () => <textarea aria-label="Reply" /> }));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => {
    const web = { current: { injectJavaScript: mocks.inject } } as unknown as Parameters<typeof useTranscriptPages>[0];
    const pages = useTranscriptPages(web, 'http://127.0.0.1/transcript.html', 'first');
    mocks.receive = pages.receive as (event: object) => void;
    return { activate: () => () => undefined, state: {}, find: { state: null, command() {} }, pages };
  },
}));

const show = (page: object | null) =>
  act(() => mocks.receive({ version: 1, type: 'page', chatId: 'garden', page: page && { working: false, ...page } }));
const sent = () => {
  const script = mocks.inject.mock.lastCall?.[0] as string;
  return embedPageCommand.parse(JSON.parse(script.match(/Receive\?\.\((\{.*\})\)/)![1]!)).action;
};

beforeEach(() => {
  mocks.inject.mockReset();
  useToastStore.setState(useToastStore.getInitialState());
  render(<EmbeddedChat chatId="garden" readOnly={false} />);
});

it('gives an opened file one bar with its name, and the message box back after it', () => {
  fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Half a sentence' } });
  show({ kind: 'file', title: 'spring-prices.md' });
  expect(screen.getAllByRole('heading').map((title) => title.textContent)).toEqual(['spring-prices.md']);
  expect(screen.getByLabelText('Reply')).not.toBeVisible();
  expect(screen.queryByRole('button', { name: 'Back to the chat' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(sent()).toBe('back');

  show(null);
  expect(screen.getByRole('heading')).toHaveTextContent('Move the exports to the queue');
  expect(screen.getByLabelText('Reply')).toBeVisible();
  expect(screen.getByLabelText('Reply')).toHaveValue('Half a sentence');
});

it('goes straight to the chat from a file another file linked to', () => {
  show({ kind: 'file', title: 'delivery-costs.md', from: 'spring-prices.md' });
  fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }));
  expect(sent()).toBe('close');
});

it('closes a picture from its bar', () => {
  show({ kind: 'picture', title: 'checkout-before.png' });
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close picture' }));
  expect(sent()).toBe('back');
});

it('says where an agent belongs, and stops it only when it can be stopped alone', () => {
  show({ kind: 'agent', title: 'Check the phone layout', working: true, stop: 'ready' });
  expect(screen.getByTestId('chat-header-parent')).toHaveTextContent('in Move the exports to the queue');
  expect(screen.getByText('Spinner')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Stop Check the phone layout' }));
  expect(sent()).toBe('stop');
  show({ kind: 'agent', title: 'Check the phone layout', working: true, stop: 'stopping' });
  expect(screen.getByRole('button', { name: 'Stop Check the phone layout' })).toBeDisabled();
  show({ kind: 'agent', title: 'Check the phone layout' });
  expect(screen.getByText('Read-only. The main agent leads it.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull();
});

it('leaves the page before the chat on a swipe back, and lets other navigation through', () => {
  expect(mocks.leave).toBeUndefined();
  show({ kind: 'file', title: 'spring-prices.md' });
  const repeat = vi.fn();
  mocks.leave?.({ data: { action: { type: 'POP' } }, repeat });
  expect(sent()).toBe('back');
  expect(repeat).not.toHaveBeenCalled();
  mocks.leave?.({ data: { action: { type: 'POP_TO' } }, repeat });
  expect(repeat).toHaveBeenCalledOnce();
});

it('says where a quote went while a page hides the message box', () => {
  act(() => setComposerQuote('garden', 'New invoices round only the total.'));
  expect(useToastStore.getState().message).toBeNull();
  show({ kind: 'file', title: 'spring-prices.md' });
  act(() => setComposerQuote('garden', 'Delivery is free from May.'));
  expect(useToastStore.getState().message).toBe('Added to your message');
});
