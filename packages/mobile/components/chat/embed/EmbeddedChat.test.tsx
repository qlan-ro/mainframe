import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { EmbeddedChat } from './EmbeddedChat';

const { retry } = vi.hoisted(() => ({ retry: vi.fn() }));

vi.mock('expo-router', () => ({
  useFocusEffect: vi.fn(),
  useNavigation: vi.fn(),
}));
vi.mock('../../../store/chats', () => ({
  useChatsStore: () => undefined,
}));
vi.mock('../ChatHeader', () => ({ ChatHeader: () => null }));
vi.mock('../ReadOnlyFooter', () => ({ ReadOnlyFooter: () => null }));
vi.mock('./EmbeddedComposer', () => ({ EmbeddedComposer: () => null }));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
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
