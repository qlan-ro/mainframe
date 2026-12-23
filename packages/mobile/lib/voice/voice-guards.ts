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
  'getSnapshot' | 'subscribe' | 'setMuted' | 'interrupt' | 'cancelRecording' | 'end' | 'usage'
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
 * agent's work is never touched. Runs for as long as one voice session.
 */
export function guardVoice(engine: Engine, host: GuardHost): () => void {
  const { signals, clock } = host;
  let awaySince: number | null = null;
  let cancelEnd = () => {};

  const quiet = (reason: VoiceHold) => {
    if (engine.getSnapshot().mode === 'live') engine.setMuted(true);
    else void engine.cancelRecording();
    engine.interrupt();
    host.held(reason);
  };
  const leave = () => {
    host.leftBehind();
    void engine.end();
    clock.schedule(() => signals.releaseBackground(), GOODBYE_MS);
  };
  const away = () => {
    awaySince = clock.now();
    if (engine.getSnapshot().microphoneOn) quiet('background');
    engine.interrupt();
    // Exact costs nothing while it waits, so it is still there when the person returns.
    if (engine.getSnapshot().mode !== 'live') return;
    signals.holdBackground();
    cancelEnd = clock.schedule(leave, BACKGROUND_LIMIT_MS);
  };
  const back = () => {
    const since = awaySince;
    awaySince = null;
    cancelEnd();
    signals.releaseBackground();
    // Timers stand still while the system suspends the app.
    const late = since !== null && clock.now() - since >= BACKGROUND_LIMIT_MS;
    if (late && engine.getSnapshot().mode === 'live') leave();
  };

  const stops = [
    signals.onInterruption((began) => began && quiet('call')),
    signals.onRoute((lostHeadset) => lostHeadset && quiet('headset')),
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
