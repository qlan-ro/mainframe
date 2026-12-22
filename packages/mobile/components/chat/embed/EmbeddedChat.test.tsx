import { useState, type ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { BackHandler } from 'react-native';
import { EmbeddedChat } from './EmbeddedChat';
import type { ChatHeader } from '../ChatHeader';
import { MV_LIGHT } from '../../../theme/tokens';
import { embedFindCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';

const { activate, focus, focused, release, retry, host, navigation } = vi.hoisted(() => ({
  host: {
    failure: 'startup-timeout' as string | null,
    find: null as object | null,
    command: vi.fn(),
    files: null as object | null,
    show: vi.fn(),
  },
  navigation: { setOptions: vi.fn() },
  activate: vi.fn(),
  focus: vi.fn(),
  focused: vi.fn(() => true),
  release: vi.fn(),
  retry: vi.fn(),
}));

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, style }: { children: React.ReactNode; style: React.CSSProperties }) => (
    <div style={style}>{children}</div>
  ),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

vi.mock('expo-router', () => ({
  useFocusEffect: focus,
  useIsFocused: focused,
  useNavigation: () => navigation,
}));
vi.mock('react-native-teleport', () => ({
  PortalHost: ({ name }: { name: string }) => <div data-testid="transcript-slot" data-host={name} />,
}));
vi.mock('../../../store/chats', () => ({
  useChatsStore: () => undefined,
}));
vi.mock('../ActiveTasksStrip', () => ({ ActiveTasksStrip: () => <p>Open tasks</p> }));
vi.mock('../../../hooks/useTaskResultToasts', () => ({ useTaskResultToasts: () => undefined }));
vi.mock('../AgentOutboxChip', () => ({ AgentOutboxChip: () => <p>Held messages</p> }));
vi.mock('../ChatQuotaPill', () => ({ ChatQuotaPill: () => null }));
vi.mock('../ChatHeader', () => ({
  ChatHeader: ({ onSearch, workspace }: ComponentProps<typeof ChatHeader>) => (
    <>
      <button type="button" onClick={() => workspace?.setOpen(!workspace.open)}>
        Files: {workspace?.tabs}
      </button>
      {onSearch && (
        <button type="button" onClick={onSearch}>
          Find in chat
        </button>
      )}
    </>
  ),
}));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../ReadOnlyFooter', () => ({ ReadOnlyFooter: () => null }));
vi.mock('./EmbeddedComposer', () => ({
  EmbeddedComposer: () => {
    const [draft, setDraft] = useState('');
    return <textarea aria-label="Reply" value={draft} onChange={(event) => setDraft(event.target.value)} />;
  },
}));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    activate,
    state: { chatId: '', running: false },
    failure: host.failure,
    retry,
    find: { state: host.find, command: host.command },
    workspace: { state: host.files, show: host.show },
  }),
}));

beforeEach(() => {
  focused.mockReturnValue(true);
  host.failure = 'startup-timeout';
  host.find = null;
  host.files = null;
  host.show.mockReset();
  host.command.mockReset();
});

const pressBack = () => (BackHandler as unknown as { press: () => boolean }).press();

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
  expect(activate).toHaveBeenCalledWith('fictional-garden', slot.dataset.host);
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
  const accepts = (query: string) =>
    embedFindCommand.safeParse({ version: 1, type: 'find', chatId: 'fictional-garden', action: 'query', query })
      .success;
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

it('gives the screen to the chat’s files while they are open, and keeps the draft for the way back', () => {
  host.find = findState('fictional-garden');
  const files = (chatId: string, open: boolean) => ({ type: 'workspace-state', chatId, open, tabs: 2 });
  host.files = files('another-chat', true);
  const chat = <EmbeddedChat chatId="fictional-garden" readOnly={false} />;
  const view = render(chat);
  fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'draft' } });
  expect(screen.getByRole('button', { name: 'Files: 0' })).toBeTruthy();
  expect(screen.getByLabelText('Reply')).toBeVisible();

  host.files = files('fictional-garden', true);
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(screen.getByLabelText('Reply')).not.toBeVisible();
  expect(screen.queryByRole('button', { name: 'Find in chat' })).toBeNull();
  expect(navigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: false });
  fireEvent.click(screen.getByRole('button', { name: 'Files: 2' }));
  expect(host.show).toHaveBeenCalledExactlyOnceWith('fictional-garden', false);
  expect(pressBack()).toBe(true);
  expect(host.show).toHaveBeenCalledTimes(2);

  host.files = files('fictional-garden', false);
  view.rerender(<EmbeddedChat chatId="fictional-garden" readOnly={false} />);
  expect(screen.getByLabelText('Reply')).toBeVisible();
  expect(screen.getByLabelText('Reply')).toHaveValue('draft');
  expect(navigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
  expect(pressBack()).toBe(false);
});
