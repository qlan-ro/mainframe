import { requestRecordingPermissionsAsync } from 'expo-audio';
import { MicrophoneDenied } from '@qlan-ro/mainframe-client-core/voice/ports';

/** The system asks only the first time. After a refusal it answers at once, and only Settings changes it. */
export async function allowMicrophone(): Promise<void> {
  const { granted } = await requestRecordingPermissionsAsync();
  if (!granted) throw new MicrophoneDenied();
}

/** `task`, or a rejection as soon as `signal` aborts. What the task still yields then goes to `discard`. */
export function untilAborted<T>(task: Promise<T>, signal: AbortSignal, discard: (value: T) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Given up.'));
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort);
    task
      .then((value) => {
        if (signal.aborted) discard(value);
        else resolve(value);
      }, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}
