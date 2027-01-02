import { beforeEach, expect, it, vi } from 'vitest';
import { MicrophoneDenied, type LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';

const native = vi.hoisted(() => {
  const state = {
    granted: true,
    log: [] as string[],
    peers: [] as unknown[],
    level: 0,
    spoken: [] as string[],
    taken: false,
  };
  return state;
});

vi.mock('../../../modules/voice-audio', () => ({
  default: {
    start: async (mode: string) => void native.log.push(`audio ${mode}`),
    stop: async () => void native.log.push('audio off'),
  },
}));
vi.mock('expo-audio', () => ({
  requestRecordingPermissionsAsync: async () => {
    native.log.push('asked');
    return { granted: native.granted };
  },
  setAudioModeAsync: async () => {
    if (native.taken) throw new Error('A call has the audio.');
  },
  IOSOutputFormat: { MPEG4AAC: 'aac ' },
  AudioQuality: { MEDIUM: 64 },
  AudioModule: {
    AudioRecorder: class {
      uri = 'file:///voice.m4a';
      prepareToRecordAsync = async () => {};
      record = () => void native.log.push('recording');
      stop = async () => void native.log.push('recorder stopped');
    },
  },
}));
vi.mock('expo-file-system', () => ({
  File: class {
    base64 = async () => 'QUJD';
    delete = () => void native.log.push('file deleted');
  },
}));
vi.mock('expo-speech', () => ({
  speak: (text: string, { onStart }: { onStart: () => void }) => {
    native.spoken.push(text);
    onStart();
  },
  stop: async () => {},
}));
vi.mock('react-native-webrtc', () => {
  class Target {
    private listeners: [string, (event: object) => void][] = [];
    addEventListener = (type: string, listener: (event: object) => void) => void this.listeners.push([type, listener]);
    emit = (type: string, event: object = {}) =>
      this.listeners.forEach(([name, listener]) => name === type && listener(event));
  }
  class Peer extends Target {
    iceGatheringState = 'complete';
    connectionState = 'new';
    localDescription = { sdp: 'offer' };
    channel = Object.assign(new Target(), { readyState: 'open', send: () => {} });
    constructor() {
      super();
      native.peers.push(this);
    }
    createDataChannel = () => this.channel;
    createOffer = async () => ({});
    setLocalDescription = async () => {};
    setRemoteDescription = async () => {};
    addTrack = () => {};
    close = () => void native.log.push('peer closed');
    getStats = async () => new Map([['in', { type: 'inbound-rtp', kind: 'audio', audioLevel: native.level }]]);
  }
  const track = Object.assign(new Target(), { enabled: true, stop: () => native.log.push('microphone released') });
  const stream = { getTracks: () => [track], getAudioTracks: () => [track], release: () => {} };
  return { RTCPeerConnection: Peer, mediaDevices: { getUserMedia: async () => stream } };
});

const { connectLive } = await import('./live-connection');
const { startRecording } = await import('./recorder');
const { SystemSpeech } = await import('./system-speech');

type FakePeer = {
  connectionState: string;
  channel: { emit(type: string, event?: object): void; readyState: string; send: () => void };
  emit(type: string, event?: object): void;
};
const peer = () => native.peers.at(-1) as FakePeer;

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(native, { granted: true, log: [], peers: [], level: 0, spoken: [], taken: false });
});

function live() {
  const giveUp = new AbortController();
  const heard = { lost: 0, speaking: [] as boolean[], messages: [] as unknown[] };
  const events: LiveConnectionEvents = {
    exchange: async () => 'answer',
    message: (data) => heard.messages.push(data),
    speaking: (active) => heard.speaking.push(active),
    lost: () => heard.lost++,
    signal: giveUp.signal,
  };
  const connection = connectLive(events);
  connection.catch(() => {});
  return { connection, heard, giveUp };
}

async function opened() {
  const session = live();
  await vi.advanceTimersByTimeAsync(0);
  peer().channel.emit('message', { data: JSON.stringify({ type: 'session.started' }) });
  return { ...session, connection: await session.connection };
}

it('reports a refused microphone and takes nothing', async () => {
  native.granted = false;
  await expect(live().connection).rejects.toBeInstanceOf(MicrophoneDenied);
  await expect(startRecording()).rejects.toBeInstanceOf(MicrophoneDenied);
  expect(native.log).toEqual(['asked', 'asked']);
});

it('rejects at once when given up, and releases a microphone that opens later', async () => {
  const { connection, giveUp } = live();
  giveUp.abort();
  await expect(connection).rejects.toThrow('Given up');
  await vi.advanceTimersByTimeAsync(0);
  expect(native.log).toEqual(['asked', 'audio call', 'microphone released', 'audio off']);
  expect(native.peers).toEqual([]);
});

it('gives a changed network a few seconds before it reports the loss', async () => {
  const { heard } = await opened();
  const change = (state: string) => {
    peer().connectionState = state;
    peer().emit('connectionstatechange');
  };
  change('disconnected');
  await vi.advanceTimersByTimeAsync(3_000);
  change('connected');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(heard.lost).toBe(0);
  change('disconnected');
  await vi.advanceTimersByTimeAsync(6_000);
  expect(heard.lost).toBe(1);
});

it('drops a message a broken channel cannot take', async () => {
  const { connection } = await opened();
  peer().channel.send = () => {
    throw new Error('closed');
  };
  expect(() => connection.send({ type: 'session.close' })).not.toThrow();
});

it('says when the voice talks, and silences only the sentence that was skipped', async () => {
  const { connection, heard } = await opened();
  const volumes: number[] = [];
  peer().emit('track', { track: { _setVolume: (volume: number) => volumes.push(volume) } });
  native.level = 0.2;
  await vi.advanceTimersByTimeAsync(300);
  expect(heard.speaking).toEqual([true]);

  connection.stopPlayback();
  native.level = 0.002;
  await vi.advanceTimersByTimeAsync(1_500);
  expect(heard.speaking).toEqual([true, false]);
  expect(volumes).toEqual([0.01]);

  native.level = 0;
  await vi.advanceTimersByTimeAsync(1_800);
  native.level = 0.2;
  await vi.advanceTimersByTimeAsync(300);
  expect(volumes).toEqual([0.01, 1]);
  expect(heard.speaking).toEqual([true, false, true]);
  connection.close();
});

it('releases everything once when the session ends', async () => {
  const { connection, heard } = await opened();
  native.log = [];
  connection.close();
  connection.close();
  expect(native.log).toEqual(['peer closed', 'microphone released', 'audio off']);
  expect(heard.lost).toBe(0);
});

it('hands over a recording and leaves no file behind', async () => {
  const recording = await startRecording();
  await vi.advanceTimersByTimeAsync(2_500);
  await expect(recording.stop()).resolves.toEqual({ audio: 'QUJD', mediaType: 'audio/mp4', durationMs: 2_500 });
  expect(native.log.slice(-3)).toEqual(['recorder stopped', 'audio off', 'file deleted']);
});

it('hands over a recording while a call has the audio', async () => {
  const recording = await startRecording();
  native.taken = true;
  await expect(recording.stop()).resolves.toMatchObject({ audio: 'QUJD' });
  expect(native.log.slice(-2)).toEqual(['audio off', 'file deleted']);
});

it('does not start reading what was stopped before the sound was ready, and frees the sound after', async () => {
  const speech = new SystemSpeech();
  const reading = speech.read('First paragraph.');
  speech.stop();
  await reading;
  expect(native.spoken).toEqual([]);

  const next = speech.read('Second paragraph.');
  await vi.advanceTimersByTimeAsync(0);
  expect(native.spoken).toEqual(['Second paragraph.']);
  speech.stop();
  await next;
  await vi.advanceTimersByTimeAsync(2_000);
  expect(native.log.at(-1)).toBe('audio off');
});
