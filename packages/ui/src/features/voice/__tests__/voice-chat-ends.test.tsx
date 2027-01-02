// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { mfToast } from '@/lib/toast';
import { connectLive } from '../platform/live-connection';
import { UnconfirmedWords } from '../UnconfirmedWords';
import { voiceApi } from '../voice-client';
import { VoiceHost } from '../VoiceHost';
import { startVoice, useVoiceSnapshot, useVoiceUi, voiceEngine } from '../voice-session';
import { fakeChat } from './fake-chat';

vi.mock('../platform/live-connection');
vi.mock('../platform/recorder');
vi.mock('../voice-client', () => ({ voiceApi: { status: vi.fn(), startLive: vi.fn(), endLive: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ mfToast: { info: vi.fn() } }));
const daemon = vi.hoisted(() => ({ listeners: new Set<(event: DaemonEvent) => void>() }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (listener: (event: DaemonEvent) => void) => {
      daemon.listeners.add(listener);
      return () => daemon.listeners.delete(listener);
    },
  },
}));

const connection = { send: vi.fn(), setMicrophone: vi.fn(), stopPlayback: vi.fn(), close: vi.fn() };
const ends = (chatId: string) =>
  act(async () => daemon.listeners.forEach((listener) => listener({ type: 'chat.ended', chatId })));

function App() {
  return (
    <TooltipProvider>
      <UnconfirmedWords snapshot={useVoiceSnapshot()} />
      <VoiceHost />
    </TooltipProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(voiceApi.status).mockResolvedValue({ hasKey: true } as never);
  vi.mocked(voiceApi.endLive).mockResolvedValue();
  vi.mocked(connectLive).mockResolvedValue(connection);
});
afterEach(async () => {
  await act(() => voiceEngine.end());
  cleanup();
  useVoiceUi.setState({ subject: null, caption: null, drafts: {}, setup: null, focus: null, panels: 0 });
});

it('ends when its chat is archived or discarded, and not when another one is', async () => {
  const { subject } = fakeChat();
  render(<App />);
  await act(() => startVoice(subject, 'live'));
  await ends('chat-2');
  expect(voiceEngine.getSnapshot().phase).toBe('listening');
  await ends('chat-1');
  expect(voiceEngine.getSnapshot()).toMatchObject({ phase: 'off', ended: 'chat-ended' });
  expect(connection.setMicrophone).toHaveBeenLastCalledWith(false);
  expect(mfToast.info).toHaveBeenCalledWith('Voice ended', expect.anything());
});

it('lets the person dismiss words that got no answer', async () => {
  const chat = fakeChat();
  useVoiceUi.setState({ panels: 1 });
  render(<App />);
  await act(() => startVoice(chat.subject, 'live'));
  chat.controller.sendKeyed.mockRejectedValueOnce(new Error('network'));
  await act(async () => void voiceEngine.sendDraft('Run the tests'));
  expect(screen.getByTestId('voice-unconfirmed')).toHaveTextContent('Run the tests');
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByTestId('voice-unconfirmed')).toBeNull();
  expect(chat.controller.sendKeyed).toHaveBeenCalledTimes(1);
});
