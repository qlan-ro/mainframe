import type { AcpRuntime } from '@qlan-ro/mainframe-client-core';

export function browserAcpRuntime(): AcpRuntime {
  const supportsBinary =
    typeof DecompressionStream !== 'undefined' &&
    typeof Response !== 'undefined' &&
    typeof Blob !== 'undefined' &&
    typeof TextDecoder !== 'undefined';
  return {
    schedule(callback, delayMs) {
      const timer = setTimeout(callback, delayMs);
      return () => clearTimeout(timer);
    },
    decodeBase64(data) {
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      return bytes;
    },
    warn: (message) => console.warn(message),
    reportListenerFailure: (message, error) => console.error(message, error),
    socketErrorMessage: () => undefined,
    formatRpcError: (error) => error,
    binary: supportsBinary
      ? {
          decodeId: (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes),
          async inflate(bytes) {
            const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
            return new Response(stream).text();
          },
        }
      : undefined,
  };
}
