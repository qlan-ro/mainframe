import type { AcpRuntime } from '../src/acp-runtime';

export const runtime: AcpRuntime = {
  schedule(callback, delayMs) {
    const timer = setTimeout(callback, delayMs);
    return () => clearTimeout(timer);
  },
  reportListenerFailure: (message, error) => console.error(message, error),
  warn: (message) => console.warn(message),
  decodeBase64: (data) => Uint8Array.from(atob(data), (character) => character.charCodeAt(0)),
  binary: {
    decodeId: (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    async inflate(bytes) {
      const stream = new Blob([Uint8Array.from(bytes)]).stream().pipeThrough(new DecompressionStream('deflate'));
      return new Response(stream).text();
    },
  },
};
