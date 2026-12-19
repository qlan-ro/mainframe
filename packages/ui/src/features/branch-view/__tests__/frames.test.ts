import { expect, it } from 'vitest';
import { sender, decoder, encode } from '../frames';

it('reconstructs UTF-8 across chunks and skips superseded replies under pressure', () => {
  const frames: string[] = [];
  const read = decoder((frame) => frames.push(frame.rows[0]!.text));
  const channel = {
    readyState: 'open',
    bufferedAmount: 0,
    bufferedAmountLowThreshold: 0,
    onbufferedamountlow: () => {},
    send(data: Uint8Array | string) {
      if (typeof data === 'string') {
        read(data);
        return;
      }
      this.bufferedAmount += data.length;
      read(new Uint8Array(data).buffer);
    },
  };
  const send = sender(channel as unknown as RTCDataChannel, () => true);
  const post = (text: string) =>
    send(encode({ revision: '1', title: 'Branch', rows: [{ id: 'm', role: 'assistant', text, complete: false }] }));
  const long = '🚀 olive'.repeat(16000);
  post(long);
  post('intermediate');
  post('final');
  expect(frames).toEqual([]);
  channel.bufferedAmount = 0;
  channel.onbufferedamountlow();
  expect(frames).toEqual([long, 'final']);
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
