import { createHarness, FakeTarget, settle } from '@qlan-ro/mainframe-client-core/test/voice-fakes';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  far: {} as never,
  read: [] as string[],
  interruptions: new Set<(began: boolean) => void>(),
}));
const far = () => phone.far as ReturnType<typeof createHarness>;
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('../voice-api', () => ({
  createPhoneVoiceApi: () => ({
    status: () => far().api.status(),
    startLive: () => far().api.startLive(),
    endLive: (id: string) => far().api.endLive(id),
    transcribe: () => far().api.transcribe(),
  }),
}));
vi.mock('../voice-platform', () => {
  const none = () => () => {};
  return {
    clock: { now: () => 0, schedule: none },
    media: { connect: (events: never) => far().media.connect(events), record: () => far().media.record() },
    speech: { read: async (text: string) => void phone.read.push(text), stop() {} },
    phoneSignals: async () => ({
      onInterruption(listener: (began: boolean) => void) {
        phone.interruptions.add(listener);
        return () => void phone.interruptions.delete(listener);
      },
      onRoute: none,
      onAway: none,
      holdBackground() {},
      releaseBackground() {},
    }),
  };
});

const { leaveVoice, sendAloud, startVoice, voiceEngine } = await import('../voice-session');
const { readAloud } = await import('../read-aloud');
const { useToastStore } = await import('../../../store/toast');

const talkTo = (id: string) => {
  const target = new FakeTarget(id);
  const drafts: string[] = [];
  const subject = {
    id,
    name: id,
    workerId: 'studio',
    workerName: 'Studio',
    shared: false,
    target: async () => target,
    keepDraft: (text: string) => void drafts.push(text),
    open() {},
  };
  return { target, subject, drafts };
};
const open = () => far().media.connections.filter(({ closed }) => !closed);

beforeEach(async () => {
  await voiceEngine.end();
  phone.far = createHarness() as never;
  phone.read = [];
});

it('opens one guarded session for two taps on the voice button', async () => {
  const { subject } = talkTo('chat-1');
  await Promise.all([startVoice(subject, 'live'), startVoice(subject, 'live')]);
  expect(far().media.connections).toHaveLength(1);
  expect(phone.interruptions.size).toBe(1);
  phone.interruptions.forEach((began) => began(true));
  expect(open()[0]!.microphone).toBe(false);
});

it.each<[string, string, VoiceMode]>([
  ['another chat', 'chat-2', 'live'],
  ['the other mode', 'chat-1', 'exact'],
])('lets a start in %s replace the one under way, and guards it', async (_, id, mode) => {
  await Promise.all([startVoice(talkTo('chat-1').subject, 'live'), startVoice(talkTo(id).subject, mode)]);
  expect(voiceEngine.getSnapshot()).toMatchObject({ targetId: id, mode });
  expect(open()).toHaveLength(mode === 'live' ? 1 : 0);
  expect(phone.interruptions.size).toBe(1);
  await voiceEngine.end();
  expect(phone.interruptions.size).toBe(0);
});

it('can start again after a start that failed', async () => {
  const { subject } = talkTo('chat-1');
  await startVoice({ ...subject, target: () => Promise.reject(new Error('gone')) }, 'live');
  expect(voiceEngine.getSnapshot().phase).toBe('off');
  await startVoice(subject, 'live');
  expect(voiceEngine.getSnapshot().phase).toBe('listening');
});

it('reads nothing aloud from the voice button on until voice ends', async () => {
  const starting = startVoice(talkTo('chat-1').subject, 'live');
  await readAloud('chat-2', 'Too early.');
  await starting;
  await readAloud('chat-2', 'Still on.');
  expect(phone.read).toEqual([]);
  expect(JSON.stringify(useToastStore.getState())).toContain('End voice first');
  await voiceEngine.end();
  await readAloud('chat-2', 'All done.');
  expect(phone.read).toEqual(['All done.']);
});

it('takes typed text only in the chat voice is on in', async () => {
  const { subject, target } = talkTo('chat-1');
  await startVoice(subject, 'live');
  expect(sendAloud('chat-2', 'Elsewhere')).toBe(false);
  expect(sendAloud('chat-1', 'Here')).toBe(true);
  await settle();
  expect(target.sent.map(({ text }) => text)).toEqual(['Here']);
});

it.each<[string, (subject: ReturnType<typeof talkTo>['subject']) => Promise<void> | void]>([
  ['the mode changes', (subject) => startVoice(subject, 'live')],
  ['the chat is archived', ({ id }) => leaveVoice(id, 'chat-ended')],
])('keeps what was recorded as a draft when %s', async (_, stop) => {
  const { subject, drafts } = talkTo('chat-1');
  await startVoice(subject, 'exact');
  await voiceEngine.record();
  await stop(subject);
  await settle();
  await settle();
  expect(drafts).toEqual(['hello agent']);
});
