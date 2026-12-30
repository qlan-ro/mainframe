import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('expo-router', () => ({ router: {} }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo/fetch', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../../lib/voice/voice-platform', () => ({
  clock: {},
  media: {},
  speech: {},
  audioRoute: {},
  phoneSignals: vi.fn(),
}));

const { chatSubject } = await import('../../lib/voice/chat-subject');
const { VoiceButton } = await import('./VoiceButton');

const server = { id: 'studio', label: 'Studio', host: 'https://studio.example', pairedAt: 0 };
const chat = { id: 'chat-1', title: 'Fix the cart total' } as Chat;

it.each([
  { name: 'the agent in a session', bot: undefined, label: 'Talk to the agent' },
  { name: 'a bot by its name', bot: 'Iris', label: 'Talk to Iris' },
])('offers to talk to $name', ({ bot, label }) => {
  render(<VoiceButton subject={chatSubject(chat, bot, server, () => {})} />);
  expect(screen.getByRole('button', { name: label })).toBeVisible();
});
