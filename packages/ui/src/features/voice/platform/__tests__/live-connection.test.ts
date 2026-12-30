// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MicrophoneDenied, type LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';
import { connectLive } from '../live-connection';

class FakeTrack extends EventTarget {
  enabled = true;
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

class FakeChannel extends EventTarget {
  readyState = 'open';
  readonly sent: unknown[] = [];
  send(data: string) {
    if (this.readyState !== 'open') throw new DOMException('closed', 'InvalidStateError');
    this.sent.push(JSON.parse(data));
  }
}

class FakePeer extends EventTarget {
  static last: FakePeer;
  readonly steps: string[] = [];
  readonly channel = new FakeChannel();
  connectionState = 'new';
  iceGatheringState = 'gathering';
  localDescription: { sdp: string } | null = null;
  constructor() {
    super();
    FakePeer.last = this;
  }
  createDataChannel(label: string) {
    this.steps.push(`channel ${label}`);
    return this.channel;
  }
  addTrack() {
    this.steps.push('track');
  }
  async createOffer() {
    this.steps.push('offer');
    return { type: 'offer', sdp: 'v=0' };
  }
  async setLocalDescription() {
    this.localDescription = { sdp: 'v=0 without candidates' };
  }
  async setRemoteDescription({ sdp }: { sdp: string }) {
    this.steps.push(`answer ${sdp}`);
  }
  close() {
    this.steps.push('closed');
  }
  gathered() {
    this.localDescription = { sdp: 'v=0 with candidates' };
    this.iceGatheringState = 'complete';
    this.dispatchEvent(new Event('icegatheringstatechange'));
  }
  says(message: object) {
    this.channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
  becomes(state: string) {
    this.connectionState = state;
    this.dispatchEvent(new Event('connectionstatechange'));
  }
}

const track = () => microphone.getAudioTracks()[0] as unknown as FakeTrack;
let microphone: MediaStream;
let getUserMedia: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FakePeer.last = undefined as unknown as FakePeer;
  const only = new FakeTrack();
  microphone = { getAudioTracks: () => [only], getTracks: () => [only] } as unknown as MediaStream;
  getUserMedia = vi.fn(async () => microphone);
  vi.stubGlobal('RTCPeerConnection', FakePeer);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function connect(change: Partial<LiveConnectionEvents> = {}) {
  const given = new AbortController();
  const events = {
    exchange: vi.fn(async (_offer: string) => 'v=0 answer'),
    message: vi.fn(),
    speaking: vi.fn(),
    lost: vi.fn(),
    signal: given.signal,
    ...change,
  };
  return { events, giveUp: () => given.abort(new Error('given up')), connecting: connectLive(events) };
}

const offered = () => vi.waitFor(() => expect(FakePeer.last?.localDescription).toBeTruthy());

async function open() {
  const call = connect();
  await offered();
  FakePeer.last.gathered();
  await vi.waitFor(() => expect(call.events.exchange).toHaveBeenCalled());
  FakePeer.last.says({ type: 'session.started' });
  return { ...call, peer: FakePeer.last, connection: await call.connecting };
}

describe('connectLive', () => {
  it('offers its data channel and gathered addresses, and is open only once the session started', async () => {
    const { events, connecting } = connect();
    const opened = vi.fn();
    void connecting.then(opened);
    await offered();
    expect(events.exchange).not.toHaveBeenCalled();
    FakePeer.last.gathered();
    await vi.waitFor(() => expect(FakePeer.last.steps).toContain('answer v=0 answer'));
    expect(events.exchange).toHaveBeenCalledWith('v=0 with candidates');
    expect(FakePeer.last.steps.indexOf('channel oai-events')).toBeLessThan(FakePeer.last.steps.indexOf('offer'));
    expect(opened).not.toHaveBeenCalled();
    FakePeer.last.says({ type: 'session.started' });
    await connecting;
    expect(events.message).toHaveBeenCalledWith({ type: 'session.started' });
    expect(FakePeer.last.channel.sent).toEqual([]);
  });

  it('passes on the daemon’s own error and frees the microphone', async () => {
    const refused = new Error('no key');
    const { connecting } = connect({ exchange: () => Promise.reject(refused) });
    await offered();
    FakePeer.last.gathered();
    await expect(connecting).rejects.toBe(refused);
    expect(track().stopped).toBe(true);
    expect(FakePeer.last.steps).toContain('closed');
  });

  it('gives up at once, without starting a session', async () => {
    const { events, giveUp, connecting } = connect();
    await offered();
    giveUp();
    await expect(connecting).rejects.toThrow('given up');
    FakePeer.last.gathered();
    await Promise.resolve();
    expect(track().stopped).toBe(true);
    expect(events.exchange).not.toHaveBeenCalled();
  });

  it('frees a microphone that is granted after the person gave up', async () => {
    let grant!: (stream: MediaStream) => void;
    getUserMedia.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    const { giveUp, connecting } = connect();
    giveUp();
    await expect(connecting).rejects.toThrow('given up');
    grant(microphone);
    await vi.waitFor(() => expect(track().stopped).toBe(true));
  });

  it.each([
    ['refused', () => getUserMedia.mockRejectedValue(new DOMException('no', 'NotAllowedError'))],
    ['missing from the web view', () => vi.stubGlobal('navigator', {})],
  ])('says so when the microphone is %s', async (_name, arrange) => {
    arrange();
    await expect(connect().connecting).rejects.toBeInstanceOf(MicrophoneDenied);
  });

  it('survives a send on a closed channel, and reports a failed connection', async () => {
    const { events, peer, connection } = await open();
    connection.send({ type: 'session.input_audio.mute' });
    peer.channel.readyState = 'closed';
    expect(() => connection.send({ type: 'session.close' })).not.toThrow();
    expect(peer.channel.sent).toEqual([{ type: 'session.input_audio.mute' }]);
    peer.becomes('failed');
    expect(events.lost).toHaveBeenCalledTimes(1);
  });

  it('waits for a dropped connection to come back before giving it up', async () => {
    const { events, peer } = await open();
    vi.useFakeTimers();
    peer.becomes('disconnected');
    peer.becomes('connected');
    vi.advanceTimersByTime(20_000);
    expect(events.lost).not.toHaveBeenCalled();
    peer.becomes('disconnected');
    vi.advanceTimersByTime(20_000);
    expect(events.lost).toHaveBeenCalledTimes(1);
  });

  it('mutes without closing, and closes without reporting a loss', async () => {
    const { events, peer, connection } = await open();
    connection.setMicrophone(false);
    expect(track()).toMatchObject({ enabled: false, stopped: false });
    connection.close();
    peer.becomes('closed');
    expect(track().stopped).toBe(true);
    expect(events.lost).not.toHaveBeenCalled();
  });
});
