import { AudioModule, AudioQuality, IOSOutputFormat, setAudioModeAsync, type RecordingOptions } from 'expo-audio';
import { File } from 'expo-file-system';
import type { VoiceRecording } from '@qlan-ro/mainframe-types';
import { RECORDING_LIMIT_MS } from '@qlan-ro/mainframe-client-core/voice/limits';
import type { ActiveRecording } from '@qlan-ro/mainframe-client-core/voice/ports';
import { claimAudio } from './audio-session';
import { allowMicrophone } from './microphone';

/** Ten minutes stay near 2.5 MB. */
const OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 24_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  web: {},
};

const microphoneMode = (on: boolean) => setAudioModeAsync({ allowsRecording: on, playsInSilentMode: true });

/** The recording is a file on this phone until it is sent or thrown away, and never longer. */
export async function startRecording(): Promise<ActiveRecording> {
  await allowMicrophone();
  const releaseAudio = await claimAudio('record');
  const recorder = new AudioModule.AudioRecorder(OPTIONS);
  const end = async () => {
    try {
      await recorder.stop();
      // During a call the system refuses this, and the recording is still good.
      await microphoneMode(false).catch((error: unknown) => console.warn('[voice] the microphone mode stayed', error));
    } finally {
      releaseAudio();
    }
    return recorder.uri ? new File(recorder.uri) : null;
  };
  try {
    await microphoneMode(true);
    await recorder.prepareToRecordAsync();
    recorder.record();
  } catch (error) {
    (await end().catch(() => null))?.delete();
    throw error;
  }
  const startedAt = Date.now();
  return {
    async stop(): Promise<VoiceRecording> {
      const durationMs = Math.min(Date.now() - startedAt, RECORDING_LIMIT_MS);
      const file = await end();
      if (!file) throw new Error('The recording is empty.');
      try {
        return { audio: await file.base64(), mediaType: 'audio/mp4', durationMs };
      } finally {
        file.delete();
      }
    },
    async cancel(): Promise<void> {
      (await end())?.delete();
    },
  };
}
