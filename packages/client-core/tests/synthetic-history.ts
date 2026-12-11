/** Synthetic binary history frames for protocol tests, as the daemon writes them (see `acp-binary-frame.ts`). */
import { deflateSync } from 'node:zlib';

/** zlib at the daemon's fast level, the payload both the binary and the base64 encodings carry. */
export function deflateBatch(payload: unknown): Uint8Array {
  return new Uint8Array(deflateSync(Buffer.from(JSON.stringify(payload)), { level: 1 }));
}

/** A `deflate+base64` batch, the text form of the same payload. */
export function base64Batch(entries: unknown[], sessionId: string) {
  const data = Buffer.from(deflateBatch(entries)).toString('base64');
  return { sessionId, encoding: 'deflate+base64', count: entries.length, data };
}

export function binaryFrame(id: string, index: number, total: number, count: number, payload: Uint8Array): ArrayBuffer {
  const idBytes = new TextEncoder().encode(id);
  const out = new Uint8Array(10 + idBytes.length + payload.length);
  const view = new DataView(out.buffer);
  out[0] = 1;
  out[1] = 1;
  view.setUint16(2, index);
  view.setUint16(4, total);
  view.setUint16(6, count);
  view.setUint16(8, idBytes.length);
  out.set(idBytes, 10);
  out.set(payload, 10 + idBytes.length);
  return out.buffer;
}

/** The frames answering request `id`, one per batch. */
export function binaryFramesFor(id: string, batches: unknown[][]): ArrayBuffer[] {
  return batches.map((batch, index) => binaryFrame(id, index, batches.length, batch.length, deflateBatch(batch)));
}
