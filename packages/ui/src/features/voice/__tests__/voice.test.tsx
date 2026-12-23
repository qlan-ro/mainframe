// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { TooltipProvider } from '@/components/ui/tooltip';
import { setSessionNavigator } from '@/lib/session-nav';
import { useUiPrefs } from '@/store/ui-prefs';
import { connectLive } from '../platform/live-connection';
import { startRecording } from '../platform/recorder';
import { saveVoiceKey, voiceApi } from '../voice-client';
import { VoiceHost } from '../VoiceHost';
import { VoicePanel } from '../VoicePanel';
import { askForVoice, startVoice, useVoiceIsHere, useVoiceUi, voiceEngine, type VoiceSubject } from '../voice-session';

vi.mock('../platform/live-connection');
vi.mock('../platform/recorder');
vi.mock('../platform/system-speech', () => ({
  SystemSpeech: class {
    read = (text: string) => (device.log.push(`read ${text}`), Promise.resolve());
    stop = () => {};
  },
}));
vi.mock('../voice-client');

const device = vi.hoisted(() => ({ log: [] as string[] }));

function fakeChat() {
  let state = createChatThreadState('chat-1');
  const listeners = new Set<() => void>();
  const inserted = (messageId: string) => ({
    key: messageId,
    outcome: Promise.resolve({ kind: 'inserted', messageId }),
  });
  const controller = {
    getThreadId: () => 'chat-1',
    getDaemonId: () => 'chat-1',
    hasRemoteId: () => true,
    getState: () => state,
    subscribeState: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
    subscribeLive: () => () => {},
    holdActive: () => () => {},
    sendKeyed: vi.fn(async (_text: string, _key: string) => inserted('message:0:top:m1')),
    replyToPermission: vi.fn(),
    cancel: vi.fn(async () => {}),
  };
  const change = (next: Partial<ChatThreadState>) =>
    act(() => {
      state = { ...state, ...next };
      listeners.forEach((listener) => listener());
    });
  const subject = {
    controller: controller as unknown as AcpChatController,
    name: 'Release bot',
    create: vi.fn(),
  } satisfies VoiceSubject;
  return { controller, subject, change };
}

let live: LiveConnectionEvents;
const connection = { send: vi.fn(), setMicrophone: vi.fn(), stopPlayback: vi.fn(), close: vi.fn() };
const asked = { permissions: { p1: {} } } as unknown as ChatThreadState['interactions'];

/** The app with the voice chat's message box on screen or not. */
function App({ chat, open = true, title }: { chat: ReturnType<typeof fakeChat>; open?: boolean; title?: string }) {
  const here = useVoiceIsHere(chat.subject.controller);
  return (
    <TooltipProvider>
      {open && here && <VoicePanel name={title ?? chat.subject.name} />}
      <VoiceHost />
    </TooltipProvider>
  );
}

const status = (hasKey: boolean) =>
  vi.mocked(voiceApi.status).mockResolvedValue({
    hasKey,
    activeSessionId: null,
    liveLimitMs: 1,
    maxRecordingBytes: 1,
    maxRecordingMs: 1,
  });

beforeEach(() => {
  device.log.length = 0;
  vi.clearAllMocks();
  localStorage.clear();
  status(true);
  vi.mocked(voiceApi.endLive).mockResolvedValue();
  vi.mocked(voiceApi.transcribe).mockResolvedValue({ text: 'Run the tests' });
  vi.mocked(saveVoiceKey).mockResolvedValue();
  vi.mocked(connectLive).mockImplementation(async (events) => ((live = events), connection));
  vi.mocked(startRecording).mockImplementation(async () => {
    device.log.push('microphone on');
    return {
      stop: async () => (device.log.push('microphone off'), { audio: 'aGk=', mediaType: 'audio/mp4', durationMs: 900 }),
      cancel: async () => void device.log.push('microphone off'),
    };
  });
});

afterEach(async () => {
  await act(() => voiceEngine.end());
  cleanup();
  setSessionNavigator(null);
  useVoiceUi.setState({ subject: null, caption: null, drafts: {}, setup: null, focus: null });
});

const says = (message: object) => act(() => live.message(message));
const heard = (delta: string, at: number) =>
  says({ type: 'session.input_transcript.delta', event_id: `e${at}`, delta, start_ms: at });
const state = () => screen.getByTestId('voice-state').textContent;

describe('first use', () => {
  it('asks before the first sound, takes the key, and then starts in the chosen mode', async () => {
    status(false);
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => askForVoice(chat.subject));
    expect(screen.getByTestId('voice-setup-consent').textContent).toMatch(/OpenAI receives what you say/);
    expect(screen.getByTestId('voice-setup-start')).toHaveProperty('disabled', true);
    await userEvent.type(screen.getByTestId('voice-setup-key'), 'sk-something');
    expect([connectLive, startRecording, voiceApi.startLive].some((call) => vi.mocked(call).mock.calls.length)).toBe(
      false,
    );
    status(true);
    await userEvent.click(screen.getByTestId('voice-setup-start'));
    expect(saveVoiceKey).toHaveBeenCalledWith('sk-something');
    await waitFor(() => expect(state()).toBe('Listening'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('voice-panel')));
  });

  it('starts nothing when the person cancels, and asks again next time', async () => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => askForVoice(chat.subject));
    await userEvent.click(screen.getByTestId('voice-setup-cancel'));
    expect(screen.queryByTestId('voice-setup')).toBeNull();
    await act(() => askForVoice(chat.subject));
    expect(screen.getByTestId('voice-setup')).toBeTruthy();
    expect(connectLive).not.toHaveBeenCalled();
  });

  it('keeps the dialog open and says so when the key is not usable', async () => {
    status(false);
    vi.mocked(saveVoiceKey).mockRejectedValue(new ApiRequestError('no', [], 400, 'voice_invalid_request'));
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => askForVoice(chat.subject));
    await userEvent.type(screen.getByTestId('voice-setup-key'), 'hello{Enter}');
    expect((await screen.findByTestId('voice-setup-error')).textContent).toMatch(/does not look like/);
    expect(connectLive).not.toHaveBeenCalled();
  });
});

describe('a Live session', () => {
  it('shows captions, mutes and unmutes, and silences the voice without stopping the agent', async () => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'live'));
    heard('Run the', 10);
    heard(' tests', 20);
    expect(screen.getByTestId('voice-caption').textContent).toBe('You Run the tests');
    await userEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(state()).toBe('Muted');
    expect(connection.setMicrophone).toHaveBeenLastCalledWith(false);
    await userEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    act(() => live.speaking(true));
    await userEvent.click(screen.getByRole('button', { name: 'Stop talking' }));
    expect(connection.stopPlayback).toHaveBeenCalled();
    expect(chat.controller.cancel).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('voice-end'));
    expect(screen.queryByTestId('voice-panel')).toBeNull();
    expect(connection.setMicrophone).toHaveBeenLastCalledWith(false);
    says({ type: 'session.closed' });
    await waitFor(() => expect(connection.close).toHaveBeenCalled());
  });

  it('never answers an approval by voice', async () => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'live'));
    chat.change({ interactions: asked });
    expect(state()).toBe('Waiting for your approval');
    expect(connection.setMicrophone).toHaveBeenLastCalledWith(false);
    expect(screen.getAllByRole('button').map((button) => button.textContent || button.ariaLabel)).toEqual(['End']);
    heard('Yes, approve it', 30);
    says({ type: 'session.delegation.created', delegation: { id: 'd1', target: 'client' }, offset_ms: 40 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 1_000)));
    expect(chat.controller.sendKeyed).not.toHaveBeenCalled();
    expect(chat.controller.replyToPermission).not.toHaveBeenCalled();
    expect(useVoiceUi.getState().drafts).toEqual({ 'chat-1': 'Yes, approve it' });
  });

  it('moves to the bar when its chat leaves the screen, and leads back', async () => {
    const chat = fakeChat();
    const opened = vi.fn();
    setSessionNavigator(opened);
    const app = render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'live'));
    expect(screen.queryByTestId('voice-bar')).toBeNull();
    app.rerender(<App chat={chat} title="Release checklist" />);
    app.rerender(<App chat={chat} open={false} />);
    expect(screen.getByTestId('voice-bar').textContent).toContain('Release checklist');
    expect(connection.close).not.toHaveBeenCalled();
    chat.change({ interactions: asked });
    expect(screen.getByRole('status').textContent).toBe('Waiting for your approval');
    useUiPrefs.setState({ sidebarView: 'tasks' });
    await userEvent.click(screen.getByTestId('voice-bar-open'));
    expect(opened).toHaveBeenCalledWith('chat-1');
    expect(useUiPrefs.getState().sidebarView).toBe('chats');
    app.rerender(<App chat={chat} />);
    expect(screen.queryByTestId('voice-bar')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('voice-panel')));
  });
});

describe('an Exact session', () => {
  it('has let go of the microphone before it reads the answer', async () => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'exact'));
    await userEvent.click(screen.getByRole('button', { name: 'Talk' }));
    expect(state()).toBe('Recording');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(chat.controller.sendKeyed).toHaveBeenCalledWith('Run the tests', expect.any(String)));
    chat.change({
      messages: [
        { id: 'm1', role: 'user', content: 'Run the tests' },
        { id: 'a1', role: 'assistant', content: [{ type: 'text', text: 'All 12 tests pass.' }] },
      ],
    });
    await waitFor(() => expect(device.log).toEqual(['microphone on', 'microphone off', 'read All 12 tests pass.']));
  });
});

describe('problems', () => {
  const failing = (code: string) =>
    vi.mocked(connectLive).mockRejectedValueOnce(new ApiRequestError('no', [], 502, code));

  it.each([
    ['voice_key_rejected', /did not accept your key/, 'Enter key'],
    ['voice_quota_exceeded', /no credit left/, 'Add credit'],
    ['voice_rate_limited', /Wait a minute/, 'Try again'],
    ['voice_no_key', /needs your OpenAI key/, 'Enter key'],
  ])('explains %s and offers the way out', async (code, text, action) => {
    failing(code);
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'live'));
    expect(screen.getByRole('alert').textContent).toMatch(text);
    expect(screen.getByRole('button', { name: action })).toBeTruthy();
  });

  it('tries again from the panel', async () => {
    failing('voice_rate_limited');
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'live'));
    await userEvent.click(screen.getByTestId('voice-retry'));
    await waitFor(() => expect(state()).toBe('Listening'));
  });
});
