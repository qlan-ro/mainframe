import type { VoiceRecording } from '@qlan-ro/mainframe-types';
import type { ActiveRecording } from '@qlan-ro/mainframe-client-core/voice/ports';
import { RECORDING_LIMIT_MS } from '@qlan-ro/mainframe-client-core/voice/limits';
import { openMicrophone, release } from './microphone';

/** Chromium records WebM, the Mac's web view MP4. Both stay near 2.5 MB for ten minutes at this rate. */
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4'];
const BITS_PER_SECOND = 32_000;

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('The recording could not be read.'));
    reader.readAsDataURL(blob);
  });
}

class MicrophoneRecording implements ActiveRecording {
  private readonly recorder: MediaRecorder;
  private readonly chunks: Blob[] = [];
  private readonly startedAt = performance.now();
  private readonly finished: Promise<void>;

  constructor(
    private readonly stream: MediaStream,
    lost: () => void,
  ) {
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    this.recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: BITS_PER_SECOND });
    this.recorder.addEventListener('dataavailable', ({ data }) => this.chunks.push(data));
    // It also stops by itself when the microphone is unplugged: what was said until then is kept.
    this.finished = new Promise((resolve) => this.recorder.addEventListener('stop', () => resolve(), { once: true }));
    // Our own `track.stop()` does not fire this.
    stream.getTracks().forEach((track) => track.addEventListener('ended', lost, { once: true }));
    this.recorder.start();
  }

  async stop(): Promise<VoiceRecording> {
    const durationMs = Math.round(Math.min(performance.now() - this.startedAt, RECORDING_LIMIT_MS));
    await this.end();
    const blob = new Blob(this.chunks, { type: this.recorder.mimeType });
    if (blob.size === 0) throw new Error('The recording is empty.');
    return { audio: await base64(blob), mediaType: blob.type, durationMs };
  }

  async cancel(): Promise<void> {
    await this.end();
    this.chunks.length = 0;
  }

  private async end(): Promise<void> {
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    release(this.stream);
    await this.finished;
  }
}

export async function startRecording(lost: () => void): Promise<ActiveRecording> {
  const stream = await openMicrophone();
  try {
    return new MicrophoneRecording(stream, lost);
  } catch (error) {
    release(stream);
    throw error;
  }
}
