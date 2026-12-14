import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { EmbeddedChat } from './EmbeddedChat';
import { MV_LIGHT } from '../../../theme/tokens';

const { activate, focus, focused, release, retry } = vi.hoisted(() => ({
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
}));

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

vi.mock('expo-router', () => ({
  useFocusEffect: focus,
  useIsFocused: focused,
}));
vi.mock('react-native-teleport', () => ({
  PortalHost: ({ name }: { name: string }) => <div data-testid="transcript-slot" data-host={name} />,
}));
vi.mock('../../../store/chats', () => ({
  useChatsStore: () => undefined,
}));
vi.mock('../ActiveTasksStrip', () => ({ ActiveTasksStrip: () => null }));
vi.mock('../../../hooks/useTaskResultToasts', () => ({ useTaskResultToasts: () => undefined }));
vi.mock('../AgentOutboxChip', () => ({ AgentOutboxChip: () => null }));
vi.mock('../ChatQuotaPill', () => ({ ChatQuotaPill: () => null }));
vi.mock('../ChatHeader', () => ({ ChatHeader: () => null }));
vi.mock('../ReadOnlyFooter', () => ({ ReadOnlyFooter: () => null }));
vi.mock('./EmbeddedComposer', () => ({ EmbeddedComposer: () => null }));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    activate,
    state: { chatId: '', running: false },
    failure: 'startup-timeout',
    retry,
  }),
}));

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
