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
export function decoder(receive: (frame: Frame) => void) {
  const line = new Uint8Array(limit);
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let used = 0;
  return (data: Uint8Array) => {
    let start = 0;
    while (start < data.length) {
      const end = data.indexOf(10, start);
      const part = data.subarray(start, end === -1 ? data.length : end);
      if (used + part.length > limit) throw new Error('Invalid shared message.');
      line.set(part, used);
      used += part.length;
      if (end === -1) return;
      if (used) receive(schema.parse(JSON.parse(utf8.decode(line.subarray(0, used)))));
      used = 0;
      start = end + 1;
    }
  };
}
