import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native-reanimated', () => ({
  default: { View: () => null },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
  withRepeat: (v: number) => v,
  Easing: { linear: (v: number) => v },
}));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../UserTurn', () => ({ UserTurn: () => null }));
vi.mock('../AssistantMessage', () => ({
  AssistantMessage: ({ live }: { live?: boolean }) =>
    React.createElement('p', { 'data-testid': 'assistant-row', 'data-live': String(!!live) }),
}));
vi.mock('../../../lib/api', () => ({ getToolResultContent: vi.fn() }));
vi.mock('../tools/SkillLoadedCard', () => ({ SkillLoadedCard: () => null }));
vi.mock('../tools/CompactionPill', () => ({ CompactionPill: () => null }));

vi.mock('../compact/CompactAssistantMessage', () => ({ CompactAssistantMessage: () => null }));

import { MessageList } from '../MessageList';
import { retainedKey, useDisclosureStore } from '../../../store/disclosure';

const assistant = (id: string): DisplayMessage => ({
  id,
  chatId: 'chat',
  type: 'assistant',
  content: [{ type: 'text', text: id }],
  timestamp: '2026-09-01T10:00:00.000Z',
});
const user = (id: string): DisplayMessage => ({ ...assistant(id), type: 'user' });

beforeEach(() => useDisclosureStore.getState().reset());

it('marks only the latest assistant turn live, and only while the chat works', () => {
  const messages = [assistant('a'), user('u'), assistant('b')];
  const view = render(<MessageList messages={messages} isWorking />);
  expect(
    screen
      .getAllByTestId('assistant-row')
      .map((row) => row.dataset.live)
      .sort(),
  ).toEqual(['false', 'true']);

  view.rerender(<MessageList messages={messages} isWorking={false} />);
  expect(screen.getAllByTestId('assistant-row').map((row) => row.dataset.live)).toEqual(['false', 'false']);
});

it('forgets what was open in a chat when its list goes away, and keeps other chats', () => {
  const mine = retainedKey('chat-1', 'tool', 'card');
  const other = retainedKey('chat-2', 'tool', 'card');
  useDisclosureStore.getState().setValues([mine, other], true);
  const view = render(<MessageList messages={[assistant('a')]} chatId="chat-1" />);

  expect(useDisclosureStore.getState().values[mine]).toBe(true);
  view.unmount();

  expect(useDisclosureStore.getState().values[mine]).toBeUndefined();
  expect(useDisclosureStore.getState().values[other]).toBe(true);
});
