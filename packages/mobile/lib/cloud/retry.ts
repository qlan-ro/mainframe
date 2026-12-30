import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { ensureLive } from './https';

/** No verdict from Cloud: the connection dropped, a proxy answered, or the service is briefly unavailable. */
export function isTransient(error: unknown) {
  if (!(error instanceof CloudError)) return true;
  return error.status >= 500 || [408, 429].includes(error.status) || error.code === 'invalid_response';
}

export function pause(ms: number, signal: AbortSignal) {
  ensureLive(signal);
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}
