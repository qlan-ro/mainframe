import type { VoiceRecording } from '@qlan-ro/mainframe-types';
import type { VoiceApi } from '../api/voice';
import type { AcpClock } from '../acp-runtime';

export interface VoiceClock extends AcpClock {
  now(): number;
}

/** Who can read what is said to a shared bot. */
export interface VoiceAudience {
  readonly revision: number;
  /** In words, such as "Everyone with access to the build worker". */
  readonly readers: string;
}

/** One piece of the agent's own prose, as it stands. Never tool output, thinking or file contents. */
export interface VoiceReply {
  /** The same for every update of the piece, across reconnects too. */
  readonly id: string;
  /** The voice message it answers. */
  readonly sentKey: string;
  readonly text: string;
  readonly done: boolean;
}

export type TargetEvent =
  | { readonly type: 'activity'; readonly running: boolean; readonly steps: number }
  | { readonly type: 'reply'; readonly reply: VoiceReply }
  /** The agent waits for an approval or an answer, which only the screen can give. */
  | { readonly type: 'attention'; readonly waiting: boolean }
  /** The chat can no longer be reached with this person's access. */
  | { readonly type: 'access-lost' };

export type SendResult =
  | { readonly kind: 'sent' }
  /** Taken back by the person: nothing to keep. */
  | { readonly kind: 'dropped' }
  /** Certainly not in the chat. */
  | { readonly kind: 'returned'; readonly text?: string }
  /** No answer came. Only the same key may send it again. */
  | { readonly kind: 'uncertain' }
  | { readonly kind: 'audience-changed' }
  /** The project's owner turned voice with shared bots off. */
  | { readonly kind: 'not-allowed' };

/** The chat a voice session talks to. It stays the same one wherever the person navigates. */
export interface VoiceTarget {
  readonly id: string;
  /**
   * Shared bots only. Read once before the first send; the target refuses sends once it differs. Rejects with
   * `VoiceNotAllowed` when the project does not allow voice.
   */
  audience?(): Promise<VoiceAudience>;
  /** A normal message, queued like any other while the agent works. A key sends at most one message. */
  send(text: string, key: string): Promise<SendResult>;
  /** The chat is about to send `text` itself, such as with photos: `follow` reports its replies under `key`. */
  expectReply?(text: string, key: string): void;
  /** Replies to this target's own sends only: earlier messages are never reported. */
  follow(listener: (event: TargetEvent) => void): () => void;
  /** Cancels the agent's turn. */
  stop(): Promise<void>;
}

/** `connect` and `record` reject with this when the person or the system refuses the microphone. */
export class MicrophoneDenied extends Error {
  constructor() {
    super('Microphone access is off.');
    this.name = 'MicrophoneDenied';
  }
}

/** The project's owner has not allowed voice with its shared bots. */
export class VoiceNotAllowed extends Error {
  constructor() {
    super('Voice with shared bots is off in this project.');
    this.name = 'VoiceNotAllowed';
  }
}

export interface LiveConnectionEvents {
  /** Sends the SDP offer to the daemon and resolves to the answer. */
  exchange(offer: string): Promise<string>;
  /** A parsed JSON message from the data channel. */
  message(data: unknown): void;
  /** Whether the voice is audible right now, from the remote track's level. */
  speaking(active: boolean): void;
  /** The peer connection or data channel failed or closed on its own. */
  lost(): void;
  /** Aborted when the person gives up on connecting: release the microphone and reject at once. */
  readonly signal: AbortSignal;
}

export interface LiveConnection {
  /**
   * Sends one JSON message on the data channel. Must not throw: a message that can no longer go out is
   * dropped, and `lost` reports the broken channel.
   */
  send(message: object): void;
  setMicrophone(on: boolean): void;
  /** Silences what is being said now, also just before `close`; later speech plays again. */
  stopPlayback(): void;
  /** Releases the microphone, the audio output and the connection. */
  close(): void;
}

export interface ActiveRecording {
  /** Resolves once the microphone is released. */
  stop(): Promise<VoiceRecording>;
  /** Releases the microphone and throws the audio away. */
  cancel(): Promise<void>;
}

export interface VoiceMedia {
  /** Resolves when audio flows and the data channel is open. The microphone starts on. */
  connect(events: LiveConnectionEvents): Promise<LiveConnection>;
  /** Calls `lost` when the microphone goes away meanwhile. What was recorded until then can still be stopped for. */
  record(lost: () => void): Promise<ActiveRecording>;
}

/** The device's own system voice. */
export interface Speech {
  /** Resolves when the text was read, or when `stop` cut it short. */
  read(text: string): Promise<void>;
  stop(): void;
}

export interface VoiceEngineDeps {
  readonly api: Pick<VoiceApi, 'status' | 'startLive' | 'endLive' | 'transcribe'>;
  readonly media: VoiceMedia;
  readonly speech: Speech;
  readonly clock: VoiceClock;
  /** A unique id, such as a UUID. */
  readonly createId: () => string;
  /** Adds unsent words to that chat's composer, after what is already there. */
  readonly keepDraft: (targetId: string, text: string) => void;
}
