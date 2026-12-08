import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ChatDetailScreen from '../../../app/chat/[chatId]';

vi.mock('expo-router', () => ({
  router: {},
  useFocusEffect: vi.fn(),
  useLocalSearchParams: () => ({ chatId: 'filtered-task', kind: 'task' }),
}));
vi.mock('../../../store/chats', () => ({
  useChatsStore: (select: (state: object) => unknown) => select({ chats: [] }),
}));
vi.mock('../DraftChat', () => ({ DraftChat: () => <div>Draft composer</div> }));
vi.mock('./EmbeddedChat', () => ({
  EmbeddedChat: ({ readOnly }: { readOnly: boolean }) => <div>{readOnly ? 'Read-only task' : 'Composer'}</div>,
}));

it('keeps an absent task read-only when opened by a task link', () => {
  render(<ChatDetailScreen />);
  expect(screen.getByText('Read-only task')).toBeVisible();
  expect(screen.queryByText('Composer')).toBeNull();
});
