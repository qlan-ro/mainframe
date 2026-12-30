import { fireEvent, render, screen } from '@testing-library/react';
import { act, useEffect } from 'react';
import { Linking } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import { FakeTarget, createHarness } from '@qlan-ro/mainframe-client-core/test/voice-fakes';
import { MicrophoneDenied } from '@qlan-ro/mainframe-client-core/voice/ports';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';

const phone = vi.hoisted(() => ({ media: {} as never, api: {} as never, resumed: 0, focused: true }));
vi.mock('expo-router', () => ({
  useFocusEffect: (effect: () => () => void) => useEffect(() => (phone.focused ? effect() : undefined), [effect]),
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('../ui/spin', () => ({ Spin: () => null }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo/fetch', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../../lib/voice/voice-api', () => ({
  createPhoneVoiceApi: () => new Proxy({}, { get: (_, name) => (phone.api as Record<string | symbol, unknown>)[name] }),
}));
vi.mock('../../lib/voice/voice-platform', () => ({
  clock: { now: () => Date.now(), schedule: () => () => {} },
  media: {
    connect: (events: never) => (phone.media as { connect(e: never): unknown }).connect(events),
    record: () => (phone.media as { record(): unknown }).record(),
  },
  speech: { read: async () => {}, stop() {} },
  audioRoute: { resume: async () => void phone.resumed++ },
  phoneSignals: async () => {
    const none = () => () => {};
    return { onInterruption: none, onRoute: none, onAway: none, holdBackground() {}, releaseBackground() {} };
  },
}));

const { startVoice, useVoiceUi, voiceEngine } = await import('../../lib/voice/voice-session');
const { VoiceSlot } = await import('./VoiceSlot');
const { VoiceBar } = await import('./VoiceBar');
const { BotComposer } = await import('../shared-bots/BotComposer');

const target = new FakeTarget('chat-1');
const subject = {
  id: 'chat-1',
  name: 'Release notes',
  workerId: 'studio',
  workerName: 'Studio',
  shared: false,
  target: async () => target,
  keepDraft() {},
  open() {},
};

let far: ReturnType<typeof createHarness>;
beforeEach(async () => {
  await voiceEngine.end();
  far = createHarness();
  Object.assign(phone, { media: far.media, api: far.api, resumed: 0, focused: true });
});

async function open(mode: 'live' | 'exact' = 'live') {
  render(<VoiceSlot subject={subject} />);
  await act(() => startVoice(subject, mode));
}
const state = () => screen.getByTestId('voice-state').textContent;
const detail = () => screen.getByTestId('voice-detail').textContent;

it('shows captions, thinking and the approval that only the screen can give', async () => {
  await open();
  expect(state()).toBe('Listening');
  act(() => far.media.live.hear('Run the tests', 100));
  expect(screen.getByTestId('voice-caption')).toHaveTextContent('You Run the tests');
  act(() => target.activity(true));
  expect(state()).toBe('Thinking');
  act(() => target.waiting(true));
  expect(state()).toBe('Waiting for your approval');
  expect(far.media.live.microphone).toBe(false);
  expect(screen.queryByTestId('voice-mute')).toBeNull();
  act(() => target.waiting(false));
});

it('explains a held microphone and takes the sound back on Unmute', async () => {
  await open();
  act(() => {
    voiceEngine.setMuted(true);
    useVoiceUi.setState({ held: 'call' });
  });
  expect(detail()).toContain('A call or another app');
  await act(async () => fireEvent.click(screen.getByTestId('voice-mute')));
  expect(phone.resumed).toBe(1);
  expect(state()).toBe('Listening');
});

it('offers the answer that came during a call, and says it without opening the microphone', async () => {
  await open();
  act(() => {
    voiceEngine.setMuted(true);
    voiceEngine.pause('call');
    useVoiceUi.setState({ held: 'call' });
  });
  expect(screen.queryByTestId('voice-hear-answer')).toBeNull();
  act(() => target.reply('All green.', { id: 'during-call' }));
  expect(detail()).toBe('The agent answered during your call. The microphone stays off until you unmute.');

  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Hear the answer' })));
  expect(phone.resumed).toBe(1);
  expect(far.media.live.contents('commentary')).toEqual(['All green.']);
  expect(state()).toBe('Muted');
  expect(far.media.live.microphone).toBe(false);
});

it.each([
  ['no key', () => (far.api.hasKey = false), 'No OpenAI key', 'Add it in Mainframe on your computer', 'voice-retry'],
  [
    'no credit',
    () => (far.api.startError = new ApiRequestError('no', [], 402, 'voice_quota_exceeded')),
    'Voice stopped',
    'no credit left',
    'voice-fix-billing',
  ],
  [
    'no permission',
    () => (far.media.connectError = new MicrophoneDenied()),
    'No microphone',
    'in Settings',
    'voice-fix-microphone',
  ],
])('says what to do with %s', async (_, arrange, label, text, action) => {
  arrange();
  const openSettings = vi.fn(async () => {});
  Object.assign(Linking, { openSettings });
  await open();
  expect(state()).toBe(label);
  expect(detail()).toContain(text);
  fireEvent.click(screen.getByTestId(action));
  expect(openSettings).toHaveBeenCalledTimes(action === 'voice-fix-microphone' ? 1 : 0);
});

it('tells blocked content, a lost line and an offline worker apart', async () => {
  await open();
  act(() => useVoiceUi.setState({ workerOnline: false }));
  expect(detail()).toBe('Studio is offline. What you say waits in the message box.');
  act(() => useVoiceUi.setState({ workerOnline: true }));
  act(() => far.media.live.events.lost());
  expect([state(), detail()]).toEqual(['Connection lost', 'The agent keeps working.']);
  await act(async () => fireEvent.click(screen.getByTestId('voice-retry')));
  act(() => far.media.live.events.message({ type: 'session.closed', event_id: 'x', reason: 'content' }));
  expect(detail()).toContain('safety filter');
});

it('names an offline worker in the bar, which has no room for the details', async () => {
  phone.focused = false;
  await open();
  render(<VoiceBar bottom={0} />);
  act(() => useVoiceUi.setState({ workerOnline: false }));
  expect(screen.getByTestId('voice-bar')).toHaveTextContent('Worker offline');
});

it('sends what is typed to a shared bot, whether or not voice is ready to', async () => {
  const send = vi.fn(async () => {});
  const composer = {
    draft: 'iris',
    botName: 'Iris',
    audience: 'Olivia',
    busy: false,
    send,
    stop: { stopping: false, run: vi.fn() },
    voice: subject,
  };
  render(<BotComposer {...composer} />);
  const type = async (value: string) => {
    fireEvent.change(screen.getByTestId('shared-bot-input'), { target: { value } });
    await act(async () => fireEvent.click(screen.getByTestId('shared-bot-send')));
    expect(screen.getByTestId('shared-bot-input')).toHaveValue('');
  };

  far.api.hasKey = false;
  await act(() => startVoice(subject, 'live'));
  expect(state()).toBe('No OpenAI key');
  expect(screen.getByTestId('shared-bot-audience')).toHaveTextContent('Olivia can read this');
  await type('What broke?');
  expect(send).toHaveBeenCalledExactlyOnceWith('What broke?', expect.any(String));

  far.api.hasKey = true;
  await act(async () => fireEvent.click(screen.getByTestId('voice-retry')));
  await type('And why?');
  expect(send).toHaveBeenCalledOnce();
  expect(target.sent.map(({ text }) => text)).toEqual(['And why?']);
});

it('drops words without an answer on Dismiss, and sends nothing again', async () => {
  await open();
  const sent = target.sent.length;
  target.results.push({ kind: 'uncertain' });
  await act(async () => void voiceEngine.sendDraft('Run the tests'));
  expect(screen.getByTestId('voice-unconfirmed')).toHaveTextContent('No answer yet to “Run the tests”');
  await act(async () => fireEvent.click(screen.getByTestId('voice-dismiss-unconfirmed')));
  expect(screen.queryByTestId('voice-unconfirmed')).toBeNull();
  expect(target.sent).toHaveLength(sent + 1);
});

it('takes the panel away when the person ends voice, and leaves the agent working', async () => {
  await open('exact');
  expect(state()).toBe('Ready');
  await act(async () => fireEvent.click(screen.getByTestId('voice-end')));
  expect(screen.queryByTestId('voice-panel')).toBeNull();
  expect(target.stops).toBe(0);
});

it('shows a row in the message box of another chat, and no floating bar over its Send', async () => {
  await startVoice(subject, 'live');
  render(
    <>
      <VoiceSlot subject={{ ...subject, id: 'chat-2' }} />
      <VoiceBar bottom={0} />
    </>,
  );
  expect(screen.getByTestId('voice-elsewhere')).toHaveTextContent('Release notes');
  expect(screen.queryByTestId('voice-bar')).toBeNull();
  await act(async () => fireEvent.click(screen.getByTestId('voice-bar-end')));
  expect(screen.queryByTestId('voice-elsewhere')).toBeNull();
});

it('shows the bar on a screen opened over the chat', async () => {
  phone.focused = false;
  await open();
  render(<VoiceBar bottom={0} />);
  expect(screen.getByTestId('voice-bar')).toHaveTextContent('Listening');
});
