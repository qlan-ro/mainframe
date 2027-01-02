import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { EmbeddedChat } from './EmbeddedChat';
import { Keyboard } from 'react-native';
import { setComposerQuote } from '../../../store/composer-quote';
import { MV_LIGHT } from '../../../theme/tokens';
import { embedFindCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';

const { activate, focus, focused, release, retry, host } = vi.hoisted(() => ({
  host: { failure: 'startup-timeout' as string | null, find: null as object | null, command: vi.fn() },
  activate: vi.fn(),
  focus: vi.fn(),
  focused: vi.fn(() => true),
  release: vi.fn(),
  retry: vi.fn(),
}));

vi.mock('./PushedRequestCard', () => ({ PushedRequestCard: () => null }));
vi.mock('../NotifyCard', () => ({ NotifyCard: () => null }));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, style }: { children: React.ReactNode; style: React.CSSProperties }) => (
    <div style={style}>{children}</div>
  ),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

vi.mock('expo-router', () => ({ useFocusEffect: focus, useIsFocused: focused, usePreventRemove: () => undefined }));
vi.mock('react-native-teleport', () => ({
  PortalHost: ({ name }: { name: string }) => <div data-testid="transcript-slot" data-host={name} />,
}));
vi.mock('../../../store/chats', () => ({
  useChatsStore: (select: (state: object) => unknown) => select({ chats: [] }),
}));
vi.mock('../ActiveTasksStrip', () => ({ ActiveTasksStrip: () => <p>Open tasks</p> }));
vi.mock('../../../hooks/useFollowMove', () => ({ useFollowMove: () => undefined }));
vi.mock('../../../hooks/useChatStanding', () => ({ useChatStanding: () => ({}) }));
vi.mock('../../../hooks/useChatComputer', () => ({ useChatComputer: () => ({ notice: null }) }));
vi.mock('./ReadOnlyChat', () => ({ ReadOnlyChat: () => null }));
vi.mock('../../../hooks/useTaskResultToasts', () => ({ useTaskResultToasts: () => undefined }));
vi.mock('../AgentOutboxChip', () => ({ AgentOutboxChip: () => <p>Held messages</p> }));
vi.mock('../ChatQuotaPill', () => ({ ChatQuotaPill: () => null }));
vi.mock('../ChatHeader', () => ({
  ChatHeader: ({ onSearch }: { onSearch?: () => void }) =>
    onSearch ? (
      <button type="button" onClick={onSearch}>
        Find in chat
      </button>
    ) : null,
}));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../AgentFooter', () => ({ TaskFooter: () => null }));
vi.mock('./EmbeddedComposer', () => ({
  EmbeddedComposer: ({ activity }: { activity: React.ReactNode }) => {
    const [draft, setDraft] = useState('');
    return (
      <>
        {activity}
        <textarea aria-label="Reply" value={draft} onChange={(event) => setDraft(event.target.value)} />
      </>
    );
  },
}));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    activate,
    state: { chatId: '', running: false },
    failure: host.failure,
    retry,
    find: { state: host.find, command: host.command },
    pages: { state: null },
  }),
}));

beforeEach(() => {
  focused.mockReturnValue(true);
  host.failure = 'startup-timeout';
  host.find = null;
  host.command.mockReset();
});

const findState = (chatId: string, available = true) => ({
  version: 1,
  type: 'find-state',
  chatId,
  available,
  open: false,
  query: '',
  current: 0,
  total: 0,
  loading: false,
  truncated: false,
});

it('explains the startup timeout and retries from the button', () => {
  render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(screen.getByText('The transcript page took too long to start.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('uses the transcript background through the composer dock', () => {
  const { container } = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  const screenRoot = container.firstElementChild;
  const transcript = screen.getByText('Transcript unavailable').parentElement?.parentElement;
  expect(screenRoot).toHaveStyle({ flex: '1', backgroundColor: MV_LIGHT.content });
  expect(transcript).toHaveClass('bg-mv-content');
});

it('keeps the transcript in the departing screen until unmount', () => {
  activate.mockReturnValue(release);
  const view = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  const slot = view.getByTestId('transcript-slot');
  const onBlur = focus.mock.lastCall?.[0]();
  expect(activate).toHaveBeenCalledWith('fictional-garden', slot.dataset.host, undefined);
  onBlur?.();
  expect(release).not.toHaveBeenCalled();

  view.unmount();
  expect(release).toHaveBeenCalledOnce();
});

it('disables touches in a covered transcript slot without removing it', () => {
  const view = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  const slot = view.getByTestId('transcript-slot');
  expect(slot.parentElement).toHaveAttribute('data-pointer-events', 'auto');
  focused.mockReturnValueOnce(false);
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(view.getByTestId('transcript-slot')).toBe(slot);
  expect(slot.parentElement).toHaveAttribute('data-pointer-events', 'none');
});

it('offers find only once this chat reports a daemon that can search its whole history', () => {
  host.failure = null;
  host.find = findState('other-chat');
  const view = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(screen.queryByRole('button', { name: 'Find in chat' })).toBeNull();
  host.find = findState('fictional-garden', false);
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(screen.queryByRole('button', { name: 'Find in chat' })).toBeNull();
  host.find = findState('fictional-garden');
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(screen.getByRole('button', { name: 'Find in chat' })).toBeTruthy();
});

it('puts the find bar in the composer place while searching and gives the draft back on Done', () => {
  host.failure = null;
  host.find = findState('fictional-garden');
  const view = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Half-written reply' } });

  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  expect(host.command).toHaveBeenLastCalledWith('fictional-garden', 'query', '');
  expect(screen.queryByRole('button', { name: 'Find in chat' })).toBeNull();
  expect(screen.getByLabelText('Reply').closest('[style*="display: none"]')).not.toBeNull();
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'lantern' } });
  expect(host.command).toHaveBeenLastCalledWith('fictional-garden', 'query', 'lantern');
  fireEvent.click(screen.getByRole('button', { name: 'Next match' }));

  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(host.command).toHaveBeenLastCalledWith('fictional-garden', 'close');
  expect(screen.queryByLabelText('Find in chat', { selector: 'input' })).toBeNull();
  expect(screen.getByLabelText('Reply')).toHaveValue('Half-written reply');
  expect(screen.getByLabelText('Reply').closest('[style*="display: none"]')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  view.unmount();
  expect(host.command).toHaveBeenLastCalledWith('fictional-garden', 'close');
});

it('makes room for the message box when something is quoted, and opens with the same word again', () => {
  host.failure = null;
  host.find = findState('fictional-garden');
  render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'lantern' } });

  act(() => setComposerQuote('fictional-garden', 'A lantern by the gate'));
  expect(host.command).toHaveBeenLastCalledWith('fictional-garden', 'close');
  expect(screen.getByLabelText('Reply').closest('[style*="display: none"]')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  expect(host.command).toHaveBeenLastCalledWith('fictional-garden', 'query', 'lantern');
  expect(screen.getByLabelText('Find in chat', { selector: 'input' })).toHaveValue('lantern');
});

it('puts the keyboard away once a match is chosen in the list, and keeps Find open', () => {
  const dismiss = vi.spyOn(Keyboard, 'dismiss');
  host.failure = null;
  host.find = { ...findState('fictional-garden'), open: true, listing: true };
  const view = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  expect(dismiss).not.toHaveBeenCalled();
  host.find = { ...findState('fictional-garden'), open: true, listing: false };
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(dismiss).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
});

it('gives a restarted or reopened page the open search back once this screen is focused', () => {
  host.failure = null;
  host.find = findState('fictional-garden');
  const view = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'lantern' } });
  host.find = { ...findState('fictional-garden'), open: true, query: 'lantern', current: 1, total: 2 };
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  host.command.mockClear();

  focused.mockReturnValue(false);
  host.find = findState('fictional-garden');
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(host.command).not.toHaveBeenCalled();

  focused.mockReturnValue(true);
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(host.command).toHaveBeenCalledExactlyOnceWith('fictional-garden', 'query', 'lantern', 1);
  expect(screen.getByLabelText('Find in chat')).toHaveValue('lantern');
});

it('replays the last settled match position, not one from a search still loading or for an older query', () => {
  host.failure = null;
  host.find = findState('fictional-garden');
  const view = render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  const report = (find: object) => {
    host.find = { ...findState('fictional-garden'), ...find };
    view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  };
  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'apples' } });
  report({ open: true, query: 'apples', current: 1, total: 2 });
  report({ open: true, query: 'apples', current: 2, total: 2, loading: true });
  host.command.mockClear();
  report({});
  expect(host.command).toHaveBeenCalledExactlyOnceWith('fictional-garden', 'query', 'apples', 1);

  report({ open: true, query: 'apples', current: 2, total: 2 });
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'pears' } });
  host.command.mockClear();
  report({});
  expect(host.command).toHaveBeenCalledExactlyOnceWith('fictional-garden', 'query', 'pears');
});

it('caps the find query at the length the page accepts', () => {
  host.failure = null;
  host.find = findState('fictional-garden');
  render(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  fireEvent.change(screen.getByLabelText('Find in chat'), { target: { value: 'fern '.repeat(240) } });
  const typed = 'fern '.repeat(240);
  const sent = host.command.mock.lastCall?.[2] as string;
  const command = { version: 1, type: 'find', chatId: 'fictional-garden', action: 'query' };
  const accepts = (query: string) => embedFindCommand.safeParse({ ...command, query }).success;
  expect(sent).toBe(typed.slice(0, sent.length));
  expect([accepts(sent), accepts(typed.slice(0, sent.length + 1))]).toEqual([true, false]);
  expect(screen.getByLabelText('Find in chat')).toHaveValue(sent);
});

it.each([
  { name: 'writable', readOnly: false, field: 'Reply' },
  { name: 'read-only', readOnly: true, field: null },
])(
  'lifts the $name dock once, from directly under the screen, for the composer and for find',
  ({ readOnly, field }) => {
    host.failure = null;
    host.find = findState('fictional-garden');
    const { container } = render(<EmbeddedChat chatId="fictional-garden" readOnly={readOnly} />);
    const docks = () => container.querySelectorAll('[data-keyboard-avoiding="padding"]');
    expect(docks()).toHaveLength(1);
    expect(docks()[0]?.parentElement).toBe(container.firstElementChild);
    if (field) expect(docks()[0]).toContainElement(screen.getByLabelText(field));
    // Past the transcript's last point, the dock gives way instead of pushing the composer under the keyboard.
    const dock = docks()[0] as HTMLElement;
    expect([dock.style.flexShrink, (dock.firstElementChild as HTMLElement).style.flexShrink]).toEqual(['1', '1']);

    fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
    expect(docks()).toHaveLength(1);
    expect(docks()[0]).toContainElement(screen.getByLabelText('Find in chat', { selector: 'input' }));
  },
);

it.each([
  { name: 'writable', readOnly: false, shown: ['Open tasks', 'Held messages'] },
  { name: 'read-only', readOnly: true, shown: ['Open tasks'] },
])('hides the $name chat activity with the composer while find is open', ({ readOnly, shown }) => {
  host.failure = null;
  host.find = findState('fictional-garden');
  render(<EmbeddedChat chatId="fictional-garden" readOnly={readOnly} />);
  const hidden = (text: string) => screen.getByText(text).closest('[style*="display: none"]') !== null;
  expect(shown.map(hidden)).toEqual(shown.map(() => false));
  if (readOnly) expect(screen.queryByText('Held messages')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Find in chat' }));
  expect(shown.map(hidden)).toEqual(shown.map(() => true));

  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(shown.map(hidden)).toEqual(shown.map(() => false));
});
