/** Binary history frames: the header shared with the daemon, and the RPC responses they complete. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { parseBinaryFrame } from '../src/acp-binary-frame';
import { RpcConnection } from '../src/acp-rpc-connection';
import { FakeSocket } from './fake-socket';
import { runtime } from './runtime';
import { binaryFrame, binaryFramesFor, deflateBatch } from './synthetic-history';

const GOLDEN = new URL(
  '../../core-rs/crates/mainframe-types/tests/fixtures/acp/binary-frame.golden.hex',
  import.meta.url,
);

const patched = (bytes: Uint8Array, at: number, value: number) =>
  Uint8Array.from(bytes, (byte, index) => (index === at ? value : byte));

describe('the frame header', () => {
  it('reads the daemon golden frame', () => {
    const hex = readFileSync(GOLDEN, 'utf8').trim().split(/\s+/);
    const bytes = Uint8Array.from(hex, (byte) => parseInt(byte, 16));
    const { payload, ...header } = parseBinaryFrame(bytes.buffer, runtime.binary!)!;
    expect(header).toEqual({ id: '17', index: 1, total: 4, count: 3 });
    expect([...payload]).toEqual([0x78, 0x01, 0xaa, 0xbb]);
  });

  const good = new Uint8Array(binaryFrame('ab', 0, 1, 0, new Uint8Array([1])));
  it.each([
    ['an empty frame', good.slice(0, 0)],
    ['a short header', good.slice(0, 9)],
    ['an unknown version', patched(good, 0, 2)],
    ['an unknown encoding', patched(good, 1, 9)],
    ['an id longer than the frame', patched(good, 9, 200)],
    ['an id that is not UTF-8', patched(good, 10, 0xff)],
  ])('refuses %s', (_name, frame) => {
    expect(parseBinaryFrame(good, runtime.binary!)).toBeDefined();
    expect(parseBinaryFrame(frame, runtime.binary!)).toBeUndefined();
  });
});

describe('a response carried by frames', () => {
  const ONE = [[{ n: 1 }, { note: 'héllo ✓' }], [{ n: 2 }], [{ n: 3 }]];
  const TWO = [[{ m: 1 }], [{ m: 2 }]];
  const inflated = (batches: unknown[][]) => batches.map((updates) => ({ count: updates.length, updates }));
  const response = (id: number, batchFrames: number) => ({
    jsonrpc: '2.0',
    id,
    result: { batchFrames, hasMore: true },
  });
  const note = (method: string) => ({ jsonrpc: '2.0', method, params: {} });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function open() {
    const socket = new FakeSocket();
    const connection = new RpcConnection('ws://test', () => socket, runtime);
    const opening = connection.open();
    socket.open();
    await opening;
    return { connection, socket };
  }

  it('delivers the batches in order, whether the frames or the response come first', async () => {
    const { connection, socket } = await open();
    expect(socket.binaryType).toBe('arraybuffer');
    const accepted = vi.fn();
    const early = connection.sendRequest('m', {}, accepted);
    socket.receive(response(1, 3));
    await settle();
    expect(accepted).not.toHaveBeenCalled();
    binaryFramesFor('1', ONE).forEach((frame) => socket.receive(frame));
    await expect(early).resolves.toStrictEqual({ hasMore: true, inflatedBatches: inflated(ONE) });
    expect(accepted).toHaveBeenCalledOnce();

    const late = connection.sendRequest('m', {});
    binaryFramesFor('2', ONE)
      .reverse()
      .forEach((frame) => socket.receive(frame));
    socket.receive(response(2, 3));
    await expect(late).resolves.toMatchObject({ inflatedBatches: inflated(ONE) });
  });

  it('holds later messages back only while a page inflates, and a failing listener loses only its own', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { connection, socket } = await open();
    const failure = new Error('listener failed');
    const events: string[] = [];
    connection.onNotification(({ method }) => {
      if (method === 'bad') throw failure;
      events.push(method);
    });
    const one = connection.sendRequest('m', {}, () => events.push('first applied'));
    const two = connection.sendRequest('m', {}, () => events.push('second applied'));
    const [head, ...rest] = binaryFramesFor('2', TWO);
    socket.receive(note('before'));
    socket.receive(head);
    socket.receive(response(1, 3));
    socket.receive(note('waiting for frames'));
    binaryFramesFor('1', ONE).forEach((frame) => socket.receive(frame));
    socket.receive(note('bad'));
    socket.receive(note('after first'));
    socket.receive(response(2, 2));
    rest.forEach((frame) => socket.receive(frame));
    socket.receive(note('after second'));
    await expect(one).resolves.toMatchObject({ inflatedBatches: inflated(ONE) });
    await expect(two).resolves.toMatchObject({ inflatedBatches: inflated(TWO) });
    await settle();
    expect(events).toEqual([
      'before',
      'waiting for frames',
      'first applied',
      'after first',
      'second applied',
      'after second',
    ]);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('draining the backlog'), failure);
  });

  const [first, second] = binaryFramesFor('1', TWO);
  const stream = deflateBatch(TWO[0]);
  const holding = (payload: Uint8Array) => [binaryFrame('1', 0, 2, 1, payload), second];
  it.each([
    ['a corrupt stream', holding(patched(stream, 4, stream[4]! ^ 0xff))],
    ['a truncated stream', holding(stream.slice(0, -3))],
    ['a payload that is not an array', holding(deflateBatch({ m: 1 }))],
    ['a frame of another total', [binaryFrame('1', 0, 1, 1, stream)]],
    ['a repeated index', [first, first]],
  ])('fails whole on %s, and the connection carries on', async (_name, frames) => {
    const { connection, socket } = await open();
    const notes: string[] = [];
    connection.onNotification(({ method }) => notes.push(method));
    const accepted = vi.fn();
    const request = connection.sendRequest('m', {}, accepted);
    frames.forEach((frame) => socket.receive(frame));
    socket.receive(response(1, 2));
    await expect(request).rejects.toMatchObject({
      code: -32000,
      message: expect.stringContaining('invalid binary history frame'),
    });
    expect(accepted).not.toHaveBeenCalled();
    await settle();
    socket.receive(note('still alive'));
    expect(notes).toEqual(['still alive']);
  });

  it('drops unreadable and unclaimed frames, and answers a page without batches at once', async () => {
    const { connection, socket } = await open();
    socket.receive(new ArrayBuffer(3));
    expect(warn).toHaveBeenCalledTimes(1);
    const request = connection.sendRequest('m', {});
    socket.receive(binaryFramesFor('99', ONE)[0]);
    socket.receive(response(1, 0));
    await expect(request).resolves.toMatchObject({ hasMore: true, inflatedBatches: [] });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('gives up on frames that never arrive at the deadline or on close', async () => {
    const { connection, socket } = await open();
    vi.useFakeTimers();
    const lost = connection.sendRequest('m', {}).catch((reason: unknown) => reason);
    socket.receive(response(1, 3));
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(lost).resolves.toMatchObject({ message: 'request timed out' });

    const closed = connection.sendRequest('m', {}).catch((reason: unknown) => reason);
    socket.receive(response(2, 1));
    connection.close();
    await expect(closed).resolves.toMatchObject({ code: -32000 });
  });
});
