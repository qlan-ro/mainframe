import { render } from '@testing-library/react';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { createHarness, FakeTarget } from '@qlan-ro/mainframe-client-core/test/voice-fakes';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';

const phone = vi.hoisted(() => ({ far: {} as never, listeners: new Set<(event: DaemonEvent) => void>() }));
const far = () => phone.far as ReturnType<typeof createHarness>;
vi.mock('expo-router', () => ({ useSegments: () => [] }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../../lib/cloud/account', () => ({ useCloudAccount: { subscribe: () => () => {} } }));
vi.mock('../../lib/daemon-client', () => ({
  daemonClient: {
    onEvent: (listener: (event: DaemonEvent) => void) => {
      phone.listeners.add(listener);
      return () => phone.listeners.delete(listener);
    },
  },
}));
vi.mock('./VoiceBar', () => ({ VoiceBar: () => null }));
vi.mock('./VoiceSetupSheet', () => ({ VoiceSetupSheet: () => null }));
vi.mock('../../lib/voice/voice-api', () => ({ createPhoneVoiceApi: () => far().api }));
vi.mock('../../lib/voice/voice-platform', () => {
  const none = () => () => {};
  return {
    clock: { now: () => 0, schedule: none },
    media: { connect: (events: never) => far().media.connect(events), record: () => far().media.record() },
    speech: { read: async () => {}, stop() {} },
    phoneSignals: async () => ({ onInterruption: none, onRoute: none, onAway: none, releaseBackground() {} }),
  };
});

phone.far = createHarness() as never;
const { startVoice, voiceEngine } = await import('../../lib/voice/voice-session');
const { VoiceHost } = await import('./VoiceHost');

it('ends voice when its chat is archived or discarded, and not when another one is', async () => {
  const ends = (chatId: string) =>
    act(async () => phone.listeners.forEach((listener) => listener({ type: 'chat.ended', chatId })));
  render(<VoiceHost />);
  const subject = { id: 'chat-1', name: 'Release', workerId: null, workerName: 'Studio', shared: false };
  const target = async () => new FakeTarget('chat-1');
  await act(() => startVoice({ ...subject, target, keepDraft() {}, open() {} }, 'live'));
  await ends('chat-2');
  expect(voiceEngine.getSnapshot().phase).toBe('listening');
  await ends('chat-1');
  expect(voiceEngine.getSnapshot().ended).toBe('chat-ended');
  expect(far().media.live.closed).toBe(true);
});
