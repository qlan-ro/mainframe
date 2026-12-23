import { mediaDevices, RTCPeerConnection, type MediaStream } from 'react-native-webrtc';
import type { LiveConnection, LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';
import { claimAudio } from './audio-session';
import { allowMicrophone, untilAborted } from './microphone';
import { RemoteVoice } from './remote-voice';

/** OpenAI answers with its own addresses, so an offer with the first few of ours is enough. */
const ICE_WAIT_MS = 2_000;
const START_WAIT_MS = 20_000;
/** A change of network recovers within a few seconds, or not at all. */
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

interface Microphone {
  readonly stream: MediaStream;
  release(): void;
}

async function openMicrophone(): Promise<Microphone> {
  await allowMicrophone();
  const releaseAudio = await claimAudio('call');
  try {
    const stream = await mediaDevices.getUserMedia({ audio: true, video: false });
    return {
      stream,
      release() {
        stream.getTracks().forEach((track) => track.stop());
        stream.release();
        releaseAudio();
      },
    };
  } catch (error) {
    releaseAudio();
    throw error;
  }
}

class PeerLink implements LiveConnection {
  private readonly peer = new RTCPeerConnection();
  private readonly channel = this.peer.createDataChannel('oai-events');
  private readonly voice = new RemoteVoice(this.peer, (active) => this.events.speaking(active));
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
    private readonly microphone: Microphone,
    private readonly events: LiveConnectionEvents,
  ) {
    this.ready.catch(() => {});
    const { stream } = microphone;
    stream.getAudioTracks().forEach((track) => {
      this.peer.addTrack(track, stream);
      track.addEventListener('ended', this.lose);
    });
    this.peer.addEventListener('track', ({ track }) => track && this.voice.attach(track));
    this.peer.addEventListener('connectionstatechange', () => this.watch(this.peer.connectionState));
    this.channel.addEventListener('close', this.lose);
    this.channel.addEventListener('message', ({ data }) => this.receive(parse(data)));
  }

  async open(): Promise<void> {
    const timer = setTimeout(() => this.failed(new Error('The voice session did not start.')), START_WAIT_MS);
    this.negotiate().catch((error: unknown) => this.failed(error));
    try {
      await untilAborted(this.ready, this.events.signal, () => {});
      this.stage = 'open';
    } finally {
      clearTimeout(timer);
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
    this.microphone.stream.getAudioTracks().forEach((track) => (track.enabled = on));
  }

  stopPlayback(): void {
    this.voice.skip();
  }

  close(): void {
    if (this.stage === 'closed') return;
    this.stage = 'closed';
    clearTimeout(this.dropped);
    this.voice.close();
    this.peer.close();
    this.microphone.release();
  }

  private get closed(): boolean {
    return this.stage === 'closed';
  }

  private async negotiate(): Promise<void> {
    await this.peer.setLocalDescription(await this.peer.createOffer());
    await iceGathered(this.peer);
    // Given up meanwhile: the exchange would start a session nobody uses.
    if (this.closed) return;
    const sdp = await this.events.exchange(this.peer.localDescription!.sdp);
    if (this.closed) return;
    await this.peer.setRemoteDescription({ type: 'answer', sdp });
  }

  private receive(message: unknown): void {
    if (this.stage === 'closed') return;
    if ((message as { type?: unknown } | undefined)?.type === 'session.started') this.started();
    this.events.message(message);
  }

  private watch(state: string): void {
    clearTimeout(this.dropped);
    if (state === 'failed' || state === 'closed') this.lose();
    if (state === 'disconnected') this.dropped = setTimeout(this.lose, DROPPED_MS);
  }

  private readonly lose = (): void => {
    if (this.stage === 'starting') this.failed(new Error('The voice connection failed.'));
    if (this.stage === 'open') this.events.lost();
  };
}

/** A Live session over WebRTC. The worker answers the offer, and the audio then flows straight to OpenAI. */
export async function connectLive(events: LiveConnectionEvents): Promise<LiveConnection> {
  const microphone = await untilAborted(openMicrophone(), events.signal, (late) => late.release());
  let link: PeerLink | undefined;
  try {
    link = new PeerLink(microphone, events);
    await link.open();
    return link;
  } catch (error) {
    if (link) link.close();
    else microphone.release();
    throw error;
  }
}
