// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';
import { startLive } from '@qlan-ro/mainframe-client-core/test/voice-fakes';
import { mfToast } from '@/lib/toast';
import { connectLive } from '../platform/live-connection';
import { startRecording } from '../platform/recorder';
import { keepOneVoice } from '../one-voice';
import { readAloud, stopReading, useReadAloud } from '../read-aloud';
import { ReadingBar } from '../ReadingBar';
import { voiceApi } from '../voice-client';
import { startVoice, voiceEngine } from '../voice-session';
import { fakeChat } from './fake-chat';

vi.mock('../platform/live-connection');
vi.mock('../platform/recorder');
vi.mock('../voice-client');

class FakeUtterance {
  onstart = () => {};
  onend = () => {};
  onerror = (_event: { error: string }) => {};
  constructor(readonly text: string) {}
}

/** What the computer is asked to say, and what is still sounding. */
const spoken: string[] = [];
let sounding: FakeUtterance | null;
const reply = { place: 'chat-1', reply: 'a1' };
const isReading = () => useReadAloud.getState().reading !== null;

beforeEach(() => {
  spoken.length = 0;
  sounding = null;
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  vi.stubGlobal('speechSynthesis', {
    speak: (one: FakeUtterance) => {
      sounding = one;
      spoken.push(one.text);
      one.onstart();
    },
    cancel: () => (sounding = null),
    getVoices: () => [],
  });
  vi.mocked(voiceApi.status).mockResolvedValue({
    hasKey: true,
    activeSessionId: null,
    liveLimitMs: 1,
    maxRecordingBytes: 1,
    maxRecordingMs: 1,
  });
});

afterEach(async () => {
  await act(async () => {
    stopReading();
    await voiceEngine.end();
  });
  cleanup();
  vi.unstubAllGlobals();
});

async function finishParagraph() {
  const before = spoken.length;
  await act(async () => sounding!.onend());
  return spoken.length > before;
}

it('reads the reply’s own words, names links, and only mentions code', async () => {
  const markdown = 'It **works**.\n\n```ts\nconst a = 1;\n```\n\nSee [the guide](https://example.com/a/b).';
  await act(async () => void readAloud(reply, markdown));
  while (await finishParagraph());
  const all = spoken.join(' ');
  expect(all).toMatch(/It works\..*Code block\..*See the guide/);
  expect(all).not.toMatch(/const a|example\.com|\*/);
  expect(isReading()).toBe(false);
});

it('shows what is being read in its own chat, stops there, and stops when that chat is left', async () => {
  const bar = render(<ReadingBar place="chat-1" />);
  expect(screen.queryByTestId('reading-bar')).toBeNull();
  await act(() => (void readAloud(reply, 'One.\n\nTwo.'), Promise.resolve()));
  expect(screen.getByRole('status').textContent).toBe('Reading the reply aloud');
  await userEvent.click(screen.getByTestId('reading-stop'));
  expect(sounding).toBeNull();
  expect(screen.queryByTestId('reading-bar')).toBeNull();
  expect(spoken).toEqual(['One.']);

  await act(async () => void readAloud(reply, 'One.'));
  bar.rerender(<ReadingBar place="chat-2" />);
  expect(sounding).toBeNull();
  expect(isReading()).toBe(false);
});

it('reads one reply at a time', async () => {
  await act(async () => void readAloud(reply, 'First.\n\nMore of it.'));
  await act(async () => void readAloud({ ...reply, reply: 'a2' }, 'Second.'));
  expect(useReadAloud.getState().reading?.reply).toBe('a2');
  expect(await finishParagraph()).toBe(false);
  expect(spoken).toEqual(['First.', 'Second.']);
});

it('says so when the computer has no voice', async () => {
  vi.stubGlobal('speechSynthesis', {
    speak: (one: FakeUtterance) => one.onerror({ error: 'synthesis-failed' }),
    cancel: () => {},
    getVoices: () => [],
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const toast = vi.spyOn(mfToast, 'error');
  await act(() => readAloud(reply, 'One.'));
  expect(toast).toHaveBeenCalledWith('This computer could not read the reply aloud.');
  expect(isReading()).toBe(false);
});

it('mutes a Live session while it reads, and lets it listen again afterwards', async () => {
  let live!: LiveConnectionEvents;
  const connection = { send: vi.fn(), setMicrophone: vi.fn(), stopPlayback: vi.fn(), close: vi.fn() };
  vi.mocked(connectLive).mockImplementation(async (events) => ((live = events), connection));
  await act(() => startVoice(fakeChat().subject, 'live'));
  act(() => live.speaking(true));
  await act(async () => void readAloud(reply, 'One.'));
  expect(connection.stopPlayback).toHaveBeenCalled();
  expect(connection.setMicrophone).toHaveBeenLastCalledWith(false);
  expect(sounding?.text).toBe('One.');
  act(() => live.speaking(false));
  await finishParagraph();
  expect(connection.setMicrophone).toHaveBeenLastCalledWith(true);

  await act(async () => void readAloud(reply, 'Two.'));
  act(() => live.speaking(true));
  expect(sounding).toBeNull();
  expect(isReading()).toBe(false);
});

it('leaves a session muted that the person had muted', async () => {
  const connection = { send: vi.fn(), setMicrophone: vi.fn(), stopPlayback: vi.fn(), close: vi.fn() };
  vi.mocked(connectLive).mockResolvedValue(connection);
  await act(() => startVoice(fakeChat().subject, 'live'));
  act(() => voiceEngine.setMuted(true));
  await act(async () => void readAloud(reply, 'One.'));
  await finishParagraph();
  expect(connection.setMicrophone).toHaveBeenLastCalledWith(false);
});

it('drops a running recording before it reads, and stops reading when one begins or voice starts', async () => {
  const log: string[] = [];
  vi.mocked(startRecording).mockImplementation(async () => ({
    stop: vi.fn(),
    cancel: async () => void log.push(`microphone off, ${spoken.length} read`),
  }));
  await act(() => startVoice(fakeChat().subject, 'exact'));
  await act(() => voiceEngine.record());
  await act(async () => void readAloud(reply, 'One.'));
  await waitFor(() => expect(spoken).toEqual(['One.']));
  expect(log).toEqual(['microphone off, 0 read']);
  await act(() => voiceEngine.record());
  expect(sounding).toBeNull();

  await act(() => voiceEngine.end());
  await act(async () => void readAloud(reply, 'Two.'));
  expect(sounding?.text).toBe('Two.');
  await act(() => startVoice(fakeChat().subject, 'exact'));
  expect(sounding).toBeNull();
});

it('lets the session speak the awaited answer once an older reply was read', async () => {
  const { engine, target, media } = await startLive();
  keepOneVoice(engine);
  engine.sendDraft('Run the tests');
  await act(async () => void readAloud(reply, 'One.'));
  await finishParagraph();
  target.reply('They pass.');
  expect(media.live.contents('commentary')).toEqual(['They pass.']);
});
