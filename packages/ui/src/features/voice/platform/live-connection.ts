import type { LiveConnection, LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';
import { openMicrophone, release } from './microphone';
import { RemoteAudio } from './remote-audio';

/** OpenAI answers with its own addresses, so an offer with the first few of ours is enough. */
const ICE_WAIT_MS = 2_000;
const START_WAIT_MS = 20_000;
/** A route change recovers within a few seconds, or not at all. */
const DROPPED_MS = 6_000;

function parse(data: unknown): unknown {
  try {
    return typeof data === 'string' ? JSON.parse(data) : undefined;
  } catch {
    return undefined;
  }
}

function iceGathered(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ICE_WAIT_MS);
    peer.addEventListener('icegatheringstatechange', () => {
      if (peer.iceGatheringState !== 'complete') return;
      clearTimeout(timer);
      resolve();
    });
  });
}

class PeerLink implements LiveConnection {
  private readonly peer = new RTCPeerConnection();
  private readonly channel = this.peer.createDataChannel('oai-events');
  private readonly audio: RemoteAudio;
  private stage: 'starting' | 'open' | 'closed' = 'starting';
  private started!: () => void;
  private failed!: (reason: unknown) => void;
  private dropped: ReturnType<typeof setTimeout> | undefined;
  /** Settles once: the session started, or it never will. */
  private readonly ready = new Promise<void>((resolve, reject) => {
    this.started = resolve;
    this.failed = reject;
  });

  constructor(
    private readonly microphone: MediaStream,
    private readonly events: LiveConnectionEvents,
  ) {
    this.audio = new RemoteAudio((active) => events.speaking(active));
    this.ready.catch(() => {});
    this.listen();
  }

  async open(): Promise<void> {
    const timer = setTimeout(() => this.failed(new Error('The voice session did not start.')), START_WAIT_MS);
    const { signal } = this.events;
    const abort = () => this.failed(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    this.negotiate().catch((error: unknown) => this.failed(error));
    try {
      await this.ready;
      this.stage = 'open';
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }

  send(message: object): void {
    if (this.channel.readyState !== 'open') return;
    try {
      this.channel.send(JSON.stringify(message));
    } catch (error) {
      console.warn('[voice] a message was not sent', error);
    }
  }

  setMicrophone(on: boolean): void {
    this.microphone.getAudioTracks().forEach((track) => (track.enabled = on));
  }

  stopPlayback(): void {
    this.audio.skip();
  }

  close(): void {
    this.stage = 'closed';
    clearTimeout(this.dropped);
    window.removeEventListener('offline', this.lose);
    release(this.microphone);
    this.audio.close();
    this.peer.close();
  }

  private listen(): void {
    this.microphone.getAudioTracks().forEach((track) => {
      this.peer.addTrack(track, this.microphone);
      track.addEventListener('ended', this.lose);
    });
    this.peer.addEventListener('track', ({ streams, track }) =>
      this.audio.attach(streams[0] ?? new MediaStream([track])),
    );
    this.peer.addEventListener('connectionstatechange', () => this.watch(this.peer.connectionState));
    this.channel.addEventListener('close', this.lose);
    this.channel.addEventListener('message', ({ data }) => this.receive(parse(data)));
    window.addEventListener('offline', this.lose);
  }

  private async negotiate(): Promise<void> {
    await this.peer.setLocalDescription(await this.peer.createOffer());
    await iceGathered(this.peer);
    // Given up meanwhile: the exchange would start a session nobody uses.
    if (this.stage === 'closed') return;
    const sdp = await this.events.exchange(this.peer.localDescription!.sdp);
    await this.peer.setRemoteDescription({ type: 'answer', sdp });
  }

  private receive(message: unknown): void {
    if (this.stage === 'closed') return;
    if ((message as { type?: unknown } | undefined)?.type === 'session.started') this.started();
    this.events.message(message);
  }

  private watch(state: RTCPeerConnectionState): void {
    clearTimeout(this.dropped);
    if (state === 'failed' || state === 'closed') this.lose();
    if (state === 'disconnected') this.dropped = setTimeout(this.lose, DROPPED_MS);
  }

  private readonly lose = (): void => {
    if (this.stage === 'starting') this.failed(new Error('The voice connection failed.'));
    if (this.stage === 'open') this.events.lost();
  };
}

/** A Live session over WebRTC. The daemon answers the offer, and the audio then flows straight to OpenAI. */
export async function connectLive(events: LiveConnectionEvents): Promise<LiveConnection> {
  const microphone = await openMicrophone(events.signal);
  let link: PeerLink | undefined;
  try {
    link = new PeerLink(microphone, events);
    await link.open();
    return link;
  } catch (error) {
    link?.close();
    release(microphone);
    throw error;
  }
}
