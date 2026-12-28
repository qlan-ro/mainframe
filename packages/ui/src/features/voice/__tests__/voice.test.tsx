// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';
import { TooltipProvider } from '@/components/ui/tooltip';
import { setSessionNavigator } from '@/lib/session-nav';
import { useUiPrefs } from '@/store/ui-prefs';
import { useInputLevel } from '../platform/input-level';
import { connectLive } from '../platform/live-connection';
import { startRecording } from '../platform/recorder';
import { voiceApi } from '../voice-client';
import { VoiceHost, VoiceSetupDialog } from '../VoiceHost';
import { DictationButtons, DictationLine } from '../Dictation';
import { VoicePanel } from '../VoicePanel';
import { askForVoice, startVoice, useDictating, useVoiceIsHere, useVoiceUi, voiceEngine } from '../voice-session';
import { VOICE_DEFAULTS, useVoicePrefs } from '../voice-prefs';
import { fakeChat } from './fake-chat';

beforeAll(async () => void (await VoiceSetupDialog.load()));

vi.mock('../platform/live-connection');
vi.mock('../platform/recorder');
vi.mock('../platform/system-speech', () => ({
  SystemSpeech: class {
    read = (text: string) => (device.log.push(`read ${text}`), Promise.resolve());
    stop = () => {};
  },
}));
// Its approval window is tested in voice-key.test.tsx.
vi.mock('../VoiceKeyStep', () => ({
  VoiceKeyStep: ({ onSaved }: { onSaved: () => void }) => <button data-testid="voice-key-enter" onClick={onSaved} />,
}));
vi.mock('../voice-client', async (original) => ({
  ...(await original<typeof import('../voice-client')>()),
  voiceApi: { status: vi.fn(), startLive: vi.fn(), endLive: vi.fn(), transcribe: vi.fn() },
}));

const device = vi.hoisted(() => ({ log: [] as string[] }));

let live: LiveConnectionEvents;
const connection = { send: vi.fn(), setMicrophone: vi.fn(), stopPlayback: vi.fn(), close: vi.fn() };
const asked = { permissions: { p1: {} } } as unknown as ChatThreadState['interactions'];

/** The app with the voice chat's message box on screen or not. */
function App({ chat, open = true, title }: { chat: ReturnType<typeof fakeChat>; open?: boolean; title?: string }) {
  const here = useVoiceIsHere(chat.subject.key);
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
  useVoicePrefs.setState(VOICE_DEFAULTS);
  status(true);
  vi.mocked(voiceApi.endLive).mockResolvedValue();
  vi.mocked(voiceApi.transcribe).mockResolvedValue({ text: 'Run the tests' });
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
  it('asks before the first sound and then starts in the chosen mode', async () => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => askForVoice(chat.subject));
    expect(screen.getByTestId('voice-setup-consent').textContent).toMatch(/OpenAI receives what you say/);
    expect([connectLive, startRecording, voiceApi.startLive].some((call) => vi.mocked(call).mock.calls.length)).toBe(
      false,
    );
    await userEvent.click(screen.getByTestId('voice-setup-start'));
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
    act(() => useInputLevel.setState({ reading: { level: 0, silent: true, name: 'Headset' } }));
    expect(state()).toBe('No sound');
    expect(screen.getByTestId('voice-no-sound')).toHaveTextContent('Nothing comes from Headset.');
    expect(screen.getByRole('button', { name: 'Open System Settings' })).toBeVisible();
    act(() => live.speaking(true));
    expect(state()).toBe('Listening');
    expect(screen.queryByTestId('voice-no-sound')).toBeNull();
    act(() => useInputLevel.setState({ reading: undefined }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop talking' }));
    expect(connection.stopPlayback).toHaveBeenCalled();
    expect(chat.controller.cancel).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('voice-end'));
    expect(screen.queryByTestId('voice-panel')).toBeNull();
    expect(connection.setMicrophone).toHaveBeenLastCalledWith(false);
    says({ type: 'session.closed' });
    await waitFor(() => expect(connection.close).toHaveBeenCalled());
  });

  it('says Listening with its lines while the agent works, until it is muted', async () => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'live'));
    chat.change({ runState: { type: 'running' } as ChatThreadState['runState'] });
    expect(state()).toBe('Listening');
    expect(screen.getByTestId('voice-lines')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(state()).toBe('Muted');
    expect(screen.queryByTestId('voice-lines')).toBeNull();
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
    expect(opened).toHaveBeenCalledWith('chat-1', undefined);
    expect(useUiPrefs.getState().sidebarView).toBe('chats');
    app.rerender(<App chat={chat} />);
    expect(screen.queryByTestId('voice-bar')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('voice-panel')));
  });
});

describe('what OpenAI reports during a Live session', () => {
  it.each([
    [{ type: 'session.closed', reason: 'content' }, 'Ended by OpenAI', /safety filter ended.*keeps working/],
    [{ type: 'error', error: { message: 'raw text' } }, 'Listening', /OpenAI reported a problem.*start again/],
  ])('puts %o into words of its own', async (message, label, text) => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'live'));
    says(message);
    expect(state()).toBe(label);
    expect(screen.getByTestId('voice-detail').textContent).toMatch(text);
  });
});

describe('dictation', () => {
  it('returns the words to the same draft without sending or reading aloud', async () => {
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'exact'));
    await userEvent.click(screen.getByRole('button', { name: 'Talk' }));
    expect(state()).toBe('Listening');
    await userEvent.click(screen.getByRole('button', { name: 'Finish dictation' }));
    await waitFor(() => expect(useVoiceUi.getState().drafts['chat-1']).toBe('Run the tests'));
    expect(chat.controller.sendKeyed).not.toHaveBeenCalled();
    chat.change({
      messages: [
        { id: 'm1', role: 'user', content: 'Run the tests' },
        { id: 'a1', role: 'assistant', content: [{ type: 'text', text: 'All 12 tests pass.' }] },
      ],
    });
    await waitFor(() => expect(device.log).toEqual(['microphone on', 'microphone off']));
  });
});

describe('dictation from the microphone', () => {
  const sent = vi.fn();
  function Box({ chat }: { chat: ReturnType<typeof fakeChat> }) {
    const dictating = useDictating();
    const here = useVoiceIsHere(chat.subject.key);
    return (
      <TooltipProvider>
        <form data-testid="chat-composer">
          {dictating ? <DictationLine /> : here && <VoicePanel inline name="Release bot" />}
          <textarea data-testid="chat-composer-input" onKeyDown={sent} />
          {dictating && <DictationButtons />}
        </form>
      </TooltipProvider>
    );
  }
  const dictate = async () => {
    const chat = fakeChat();
    render(<Box chat={chat} />);
    await act(() => startVoice({ ...chat.subject, dictate: true }, 'exact'));
    expect(screen.getByRole('status')).toHaveTextContent('Recording');
  };
  const over = () => waitFor(() => expect(voiceEngine.getSnapshot().phase).toBe('off'));

  it.each(['button', 'field'])('ends with the words in the draft on Enter in the %s', async (from) => {
    await dictate();
    if (from === 'field') act(() => screen.getByTestId('chat-composer-input').focus());
    await userEvent.keyboard('{Enter}');
    await over();
    expect(useVoiceUi.getState().drafts['chat-1']).toBe('Run the tests');
    expect(sent).not.toHaveBeenCalled();
    expect(screen.queryByTestId('voice-dictation')).toBeNull();
  });

  it('ends without words on Esc', async () => {
    await dictate();
    await userEvent.keyboard('{Escape}');
    await over();
    expect(voiceApi.transcribe).not.toHaveBeenCalled();
    expect(useVoiceUi.getState().drafts).toEqual({});
    expect(device.log).toEqual(['microphone on', 'microphone off']);
  });

  it('stays to say what went wrong, and ends once a second try brings the words', async () => {
    vi.mocked(voiceApi.transcribe).mockRejectedValueOnce(
      new ApiRequestError('no', [], 502, 'voice_provider_unavailable'),
    );
    await dictate();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await over();
    expect(useVoiceUi.getState().drafts['chat-1']).toBe('Run the tests');
  });
});

describe('a key that is rejected after dictation', () => {
  const rejected = async () => {
    vi.mocked(voiceApi.transcribe).mockRejectedValueOnce(new ApiRequestError('no', [], 502, 'voice_key_rejected'));
    const chat = fakeChat();
    render(<App chat={chat} />);
    await act(() => startVoice(chat.subject, 'exact'));
    await userEvent.click(screen.getByRole('button', { name: 'Talk' }));
    await userEvent.click(screen.getByRole('button', { name: 'Finish dictation' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Enter key' }));
    await userEvent.click(screen.getByTestId('voice-key-enter'));
    return chat;
  };

  it('transcribes the kept recording once the key is corrected', async () => {
    const chat = await rejected();
    await userEvent.click(screen.getByRole('button', { name: 'Transcribe the recording' }));
    await waitFor(() => expect(useVoiceUi.getState().drafts['chat-1']).toBe('Run the tests'));
    expect(chat.controller.sendKeyed).not.toHaveBeenCalled();
    expect(screen.queryByTestId('voice-setup')).toBeNull();
    expect(startRecording).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('voice-panel')));
  });

  it('starts anew when the session ended meanwhile', async () => {
    await rejected();
    await act(() => voiceEngine.end());
    await userEvent.click(screen.getByRole('button', { name: 'Start talking' }));
    await waitFor(() => expect(state()).toBe('Listening'));
  });

  it('starts in another chat that asks for the key, whatever this one has kept', async () => {
    await rejected();
    const other = fakeChat();
    act(() => useVoiceUi.setState({ setup: { subject: { ...other.subject, key: 'other' }, reason: 'key' } }));
    expect(screen.queryByRole('button', { name: 'Transcribe the recording' })).toBeNull();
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
