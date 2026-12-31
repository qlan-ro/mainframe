import { createHash } from 'node:crypto';
import { afterAll } from 'vitest';

/** A page takes its timers with it; in tests they are Node's, and one that outlives jsdom fails the whole run. */
export function endTimersWithPage(): void {
  const started = new Set<ReturnType<typeof setTimeout>>();
  // A file may end with fake timers on.
  const realClearTimeout = globalThis.clearTimeout;
  const track = <Start extends typeof setTimeout | typeof setInterval>(start: Start): Start =>
    Object.assign((...args: Parameters<typeof setTimeout>) => {
      const timer = start(...args);
      started.add(timer);
      return timer;
    }, start) as Start;
  globalThis.setTimeout = track(globalThis.setTimeout);
  globalThis.setInterval = track(globalThis.setInterval);
  afterAll(() => started.forEach((timer) => realClearTimeout(timer)));
}

/** WebCrypto hashes on a thread pool: on a busy machine hashes, and the message ids made from them, finish out of order. */
export function hashInCallOrder(): void {
  const digest: SubtleCrypto['digest'] = async (algorithm, data) => {
    const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
    if (name.toUpperCase() !== 'SHA-256') throw new DOMException(`Unsupported digest: ${name}`, 'NotSupportedError');
    const hash = createHash('sha256');
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    return new Uint8Array(hash.update(bytes).digest()).buffer;
  };
  Object.defineProperty(crypto.subtle, 'digest', { value: digest, configurable: true, writable: true });
}
