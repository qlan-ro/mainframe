import type { VoiceClock } from '@qlan-ro/mainframe-client-core/voice/ports';
import type { VoiceEngine } from '@qlan-ro/mainframe-client-core/voice/voice-engine';

/** Why the phone, and not the person, turned the microphone off. */
export type VoiceHold = 'call' | 'headset' | 'background';

/** iOS gives a suspended app about 30 seconds, and ending the paid session takes some of them. */
export const BACKGROUND_LIMIT_MS = 20_000;
/** Long enough for the worker to hear that the session is over. */
const GOODBYE_MS = 5_000;

type Engine = Pick<
  VoiceEngine,
  'getSnapshot' | 'subscribe' | 'setMuted' | 'pause' | 'unpause' | 'finishRecording' | 'end' | 'usage'
>;

export interface PhoneSignals {
  onInterruption(listener: (began: boolean) => void): () => void;
  onRoute(listener: (lostHeadset: boolean) => void): () => void;
  onAway(listener: (away: boolean) => void): () => void;
  holdBackground(): void;
  releaseBackground(): void;
}

interface GuardHost {
  readonly signals: PhoneSignals;
  readonly clock: VoiceClock;
  held(reason: VoiceHold): void;
  /** Voice was ended because the app stayed in the background. */
  leftBehind(): void;
}

/**
 * Turns the microphone off when the phone needs it elsewhere, and keeps it off until the person taps. The
 * agent's work is never touched, and answers that come once the interruption is over are read. Runs for as long as one voice session.
 */
export function guardVoice(engine: Engine, host: GuardHost): () => void {
  const { signals, clock } = host;
  let awaySince: number | null = null;
  let cancelEnd = () => {};
  let finishing = 0;

  const isLive = () => engine.getSnapshot().mode === 'live';
  /** Exact has no microphone to unmute, so nothing else would end these. Live stays quiet until the person unmutes. */
  const passed = () => {
    if (!isLive()) engine.unpause();
  };
  /** Answering a call takes the person out of the app, so the system is asked to let the words be written down. */
  const keepRecording = async () => {
    if (!engine.getSnapshot().microphoneOn) return;
    finishing++;
    signals.holdBackground();
    await engine.finishRecording('draft');
    if (--finishing === 0) signals.releaseBackground();
  };
  const quiet = (reason: VoiceHold) => {
    if (isLive()) engine.setMuted(true);
    else void keepRecording();
    engine.pause(reason);
    host.held(reason);
  };
  const leave = () => {
    host.leftBehind();
    void engine.end('replaced');
    clock.schedule(() => signals.releaseBackground(), GOODBYE_MS);
  };
  const away = () => {
    awaySince = clock.now();
    if (engine.getSnapshot().microphoneOn) quiet('background');
    engine.pause('background');
    // Exact costs nothing while it waits, so it is still there when the person returns.
    if (!isLive()) return;
    signals.holdBackground();
    cancelEnd = clock.schedule(leave, BACKGROUND_LIMIT_MS);
  };
  const back = () => {
    const since = awaySince;
    awaySince = null;
    cancelEnd();
    engine.unpause('background');
    passed();
    signals.releaseBackground();
    // Timers stand still while the system suspends the app.
    const late = since !== null && clock.now() - since >= BACKGROUND_LIMIT_MS;
    if (late && isLive()) leave();
  };

  const stops = [
    signals.onInterruption((began) => (began ? quiet('call') : passed())),
    signals.onRoute((lostHeadset) => {
      if (!lostHeadset) return;
      quiet('headset');
      passed();
    }),
    signals.onAway((left) => (left ? away() : back())),
    // It may connect only after the person left.
    engine.subscribe(() => {
      if (awaySince !== null && engine.getSnapshot().microphoneOn) quiet('background');
    }),
  ];
  return () => {
    cancelEnd();
    stops.forEach((stop) => stop());
  };
}
