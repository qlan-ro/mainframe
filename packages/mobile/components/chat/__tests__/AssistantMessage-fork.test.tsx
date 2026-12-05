import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import React from 'react';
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

const TEXT = [{ type: 'text' as const, text: 'Done.' }];

it('offers no Fork action unless the turn can be forked', () => {
  render(<AssistantMessage content={TEXT} />);

  expect(screen.queryByTestId('assistant-message-fork')).toBeNull();
  expect(screen.getByTestId('assistant-message-copy')).toBeTruthy();
});

it('forks from the turn and is inert until the fork settles', async () => {
  let finish: () => void = () => {};
  const onFork = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  render(<AssistantMessage content={TEXT} onFork={onFork} />);

  fireEvent.click(screen.getByTestId('assistant-message-fork'));
  fireEvent.click(screen.getByTestId('assistant-message-fork'));

  expect(onFork).toHaveBeenCalledTimes(1);
  finish();
  await waitFor(() => expect(screen.getByTestId('assistant-message-fork').style.opacity).toBe('1'));
});
