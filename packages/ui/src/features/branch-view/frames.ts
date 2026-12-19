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
