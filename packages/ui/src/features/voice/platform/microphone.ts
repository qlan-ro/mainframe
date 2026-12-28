import { measureInput, stopMeasuring } from './input-level';
import { MicrophoneDenied } from '@qlan-ro/mainframe-client-core/voice/ports';

const CONSTRAINTS = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };

export function release(stream: MediaStream): void {
  stopMeasuring(stream);
  stream.getTracks().forEach((track) => track.stop());
}

/**
 * Opens the microphone. A refusal, a missing one and one in use all reject as `MicrophoneDenied`: the
 * person fixes each in the same place. When `signal` aborts first it rejects at once and frees a late answer.
 */
export async function openMicrophone(signal?: AbortSignal): Promise<MediaStream> {
  signal?.throwIfAborted();
  // WebKit leaves it out when the app has no microphone entitlement.
  if (!navigator.mediaDevices?.getUserMedia) throw new MicrophoneDenied();
  const opening = navigator.mediaDevices.getUserMedia(CONSTRAINTS).catch((error: unknown) => {
    console.warn('[voice] microphone unavailable', error);
    throw new MicrophoneDenied();
  });
  if (!signal) {
    const stream = await opening;
    measureInput(stream);
    return stream;
  }
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    opening
      .then((stream) => {
        if (signal.aborted) return release(stream);
        measureInput(stream);
        resolve(stream);
      }, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}
