import { createHash } from 'node:crypto';
import { afterAll } from 'vitest';

/** A page takes its timers with it; in tests they are Node's, and one that outlives jsdom fails the whole run. */
export function endTimersWithPage(): void {
  const started = new Set<ReturnType<typeof setTimeout>>();
  const track = <Start extends typeof setTimeout | typeof setInterval>(start: Start): Start =>
    Object.assign((...args: Parameters<typeof setTimeout>) => {
      const timer = start(...args);
      started.add(timer);
      return timer;
    }, start) as Start;
  globalThis.setTimeout = track(globalThis.setTimeout);
  globalThis.setInterval = track(globalThis.setInterval);
  afterAll(() => started.forEach((timer) => clearTimeout(timer)));
}

/** WebCrypto hashes on a thread pool: on a busy machine hashes, and the message ids made from them, finish out of order. */
export function hashInCallOrder(): void {
  const digest: SubtleCrypto['digest'] = async (algorithm, data) => {
    const hash = createHash(typeof algorithm === 'string' ? algorithm : algorithm.name);
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    return new Uint8Array(hash.update(bytes).digest()).buffer;
  };
  Object.defineProperty(crypto.subtle, 'digest', { value: digest, configurable: true, writable: true });
}
