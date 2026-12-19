import { expect, it } from 'vitest';
import { decoder } from '../frames';

it('reconstructs a UTF-8 snapshot split across worker chunks', () => {
  const frames: string[] = [];
  const read = decoder((frame) => frames.push(frame.rows[0]!.text));
  const text = '🚀 olive'.repeat(16000);
  const bytes = new TextEncoder().encode(
    JSON.stringify({ revision: '1', title: 'Branch', rows: [{ id: 'm', role: 'assistant', text, complete: false }] }),
  );
  for (let offset = 0; offset < bytes.length; offset += 16383) read(bytes.slice(offset, offset + 16383).buffer);
  expect(frames).toEqual([]);
  read('end');
  expect(frames).toEqual([text]);
});

it('refuses private metadata and oversized input before rendering any partial rows', () => {
  const read = decoder(() => {
    throw new Error('rendered');
  });
  expect(() => read(new ArrayBuffer(30000))).toThrow('Invalid shared message');
  const frame = { title: 'a', revision: 'b', rows: [], privatePath: 'hidden' };
  read(new Uint8Array(new TextEncoder().encode(JSON.stringify(frame))).buffer);
  expect(() => read('end')).toThrow(/privatePath/);
});
