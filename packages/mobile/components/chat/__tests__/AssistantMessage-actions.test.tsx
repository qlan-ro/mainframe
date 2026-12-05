import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import React from 'react';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { AssistantMessage } from '../AssistantMessage';

vi.mock('lucide-react-native', () => {
  const Icon = () => React.createElement('span');
  return { GitFork: Icon, Copy: Icon, Check: Icon };
});
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../tools', () => ({ ToolCardRouter: () => null }));
vi.mock('../AssistantContentBlock', () => ({ AssistantContentBlock: () => null }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }));
vi.mock('expo-haptics', () => ({ notificationAsync: vi.fn(), NotificationFeedbackType: { Success: 'success' } }));

const settled: DisplayContent[] = [{ type: 'text', text: 'Done.' }];
const streaming = [
  { type: 'text', text: 'Hal', segment: { itemId: 'i', key: 'k', origin: 'live', streaming: true } },
] as unknown as DisplayContent[];

it('offers neither Copy nor Fork while the chat is still running the turn', () => {
  render(<AssistantMessage content={settled} live onFork={async () => {}} />);

  expect(screen.queryByTestId('assistant-message-copy')).toBeNull();
  expect(screen.queryByTestId('assistant-message-fork')).toBeNull();
});

it('offers neither while the turn still has streaming prose, even when the chat reports idle', () => {
  render(<AssistantMessage content={streaming} onFork={async () => {}} />);

  expect(screen.queryByTestId('assistant-message-copy')).toBeNull();
  expect(screen.queryByTestId('assistant-message-fork')).toBeNull();
});

it('offers both on a settled turn', () => {
  render(<AssistantMessage content={settled} onFork={async () => {}} />);

  expect(screen.getByTestId('assistant-message-copy')).toBeTruthy();
  expect(screen.getByTestId('assistant-message-fork')).toBeTruthy();
});
