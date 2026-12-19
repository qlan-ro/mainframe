import { z } from 'zod';

const schema = z
  .object({
    revision: z.string().min(1).max(128),
    title: z.string().max(512),
    rows: z
      .array(
        z
          .object({
            id: z.string().min(1).max(256),
            role: z.enum(['user', 'assistant', 'tool']),
            text: z.string(),
            complete: z.boolean(),
          })
          .strict(),
      )
      .max(5000),
  })
  .strict();
export type Frame = z.infer<typeof schema>;

const limit = 2 * 1024 * 1024;
const chunk = 16 * 1024;
export function encode(frame: Frame) {
  const payload = new TextEncoder().encode(JSON.stringify(schema.parse(frame)));
  if (payload.length > limit) throw new Error('This conversation is too large to share. Start a shorter branch.');
  return payload;
}

export function decoder(receive: (frame: Frame) => void) {
  let bytes = 0;
  let parts: Uint8Array[] = [];
  return (data: unknown) => {
    if (data === 'end') {
      const payload = new Uint8Array(bytes);
      let offset = 0;
      for (const part of parts) {
        payload.set(part, offset);
        offset += part.length;
      }
      bytes = 0;
      parts = [];
      const json = new TextDecoder('utf-8', { fatal: true }).decode(payload);
      receive(schema.parse(JSON.parse(json)));
      return;
    }
    if (
      !(data instanceof ArrayBuffer) ||
      !data.byteLength ||
      data.byteLength > chunk ||
      bytes + data.byteLength > limit ||
      parts.length >= limit / chunk
    )
      throw new Error('Invalid shared message.');
    bytes += data.byteLength;
    parts.push(new Uint8Array(data));
  };
}

export function sender(channel: RTCDataChannel, allowed: () => boolean) {
  let current: Uint8Array | undefined;
  let next: Uint8Array | undefined;
  let offset = 0;
  function flush() {
    while (allowed() && channel.readyState === 'open' && channel.bufferedAmount < chunk * 8) {
      if (!current) {
        current = next;
        next = undefined;
        offset = 0;
      }
      if (!current) return;
      channel.send(current.slice(offset, offset + chunk));
      offset += chunk;
      if (offset >= current.byteLength) {
        channel.send('end');
        current = undefined;
      }
    }
  }
  channel.bufferedAmountLowThreshold = chunk * 2;
  channel.onbufferedamountlow = flush;
  return (data: Uint8Array) => {
    next = data;
    flush();
  };
}
