import { requireNativeModule, type NativeModule } from 'expo';

export type VoiceAudioMode = 'call' | 'record' | 'playback';

export interface VoiceRoute {
  readonly output: 'speaker' | 'earpiece' | 'headset';
  /** A headset is connected, whether or not it plays. */
  readonly headset: boolean;
}

type Events = {
  /** A call, Siri or another app took the audio, or gave it back. */
  interruption(event: { readonly began: boolean }): void;
  route(event: VoiceRoute & { readonly lostHeadset: boolean }): void;
};

declare class VoiceAudioModule extends NativeModule<Events> {
  start(mode: VoiceAudioMode): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
  route(): VoiceRoute;
  holdBackground(): Promise<void>;
  releaseBackground(): Promise<void>;
}

export default requireNativeModule<VoiceAudioModule>('VoiceAudio');
