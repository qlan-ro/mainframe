import type { VoiceEngine } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { beforeReading, stopReading, useReadAloud } from './read-aloud';

type Engine = Pick<VoiceEngine, 'getSnapshot' | 'subscribe' | 'pause' | 'unpause' | 'setMuted' | 'cancelRecording'>;

/**
 * Keeps a voice session and Read aloud from sounding, or listening, at once. Reading quiets the session and
 * turns its microphone off, which would hear it. The session speaking up or listening again stops the reading.
 */
export function keepOneVoice(engine: Engine, recordingCancelled?: () => void): void {
  let mutedHere = false;
  const busy = () => {
    const { phase, microphoneOn } = engine.getSnapshot();
    return phase === 'speaking' || microphoneOn;
  };
  let wasBusy = busy();
  engine.subscribe(() => {
    const isBusy = busy();
    if (isBusy && !wasBusy) stopReading();
    wasBusy = isBusy;
  });
  beforeReading(async () => {
    const { mode, microphoneOn } = engine.getSnapshot();
    engine.pause('reading');
    if (!microphoneOn) return;
    if (mode === 'exact') {
      await engine.cancelRecording();
      return recordingCancelled?.();
    }
    mutedHere = true;
    engine.setMuted(true);
  });
  useReadAloud.subscribe(({ reading }) => {
    if (reading) return;
    engine.unpause('reading');
    if (!mutedHere) return;
    mutedHere = false;
    engine.setMuted(false);
  });
}
