/** A prompt or a Stop does not wait out the reconnect delay (`connectNow`). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { FakeSocket, initializeResult } from './acp-client-test-kit';
import { AcpFacadeClient } from '../acp-client';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A connected client whose daemon went away; `answer` lets the newest socket in. */
async function dropped() {
  const sockets: FakeSocket[] = [];
  const createSocket = () => {
    sockets.push(new FakeSocket());
    return sockets[sockets.length - 1]!;
  };
  const client = new AcpFacadeClient('mock-cli', { url: () => 'ws://test/acp/mock-cli', createSocket });
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const answer = async () => {
    sockets[sockets.length - 1]!.onopen?.();
    await settle();
    sockets[sockets.length - 1]!.reply({ result: initializeResult() });
    await settle();
  };
  const first = client.ensureConnected();
  await answer();
  await first;
  const gap = vi.fn();
  client.onGap(gap);
  sockets[0]!.close();
  return { client, sockets, answer, gap };
}

it('connects at once, once for every caller, and tells the attached sessions', async () => {
  const { client, sockets, answer, gap } = await dropped();
  const waits = [client.connectNow(), client.connectNow()];
  expect(sockets).toHaveLength(2);
  await answer();
  await Promise.all(waits);
  expect(gap).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sockets).toHaveLength(2);
});

it('says nothing was sent when the daemon refuses the connection, and tries again later', async () => {
  const { client, sockets, answer, gap } = await dropped();
  const failed = expect(client.connectNow()).rejects.toBeInstanceOf(NotSentError);
  sockets[1]!.close();
  await failed;
  await vi.advanceTimersByTimeAsync(15_000);
  expect(sockets).toHaveLength(3);
  await answer();
  expect(gap).toHaveBeenCalledOnce();
});

it.each([
  { name: 'the next call', again: true },
  { name: 'the next try', again: false },
])('stops waiting for a connection that hangs, and $name opens another', async ({ again }) => {
  const { client, sockets, answer, gap } = await dropped();
  const hung = expect(client.connectNow()).rejects.toEqual(new NotSentError('acp connection timed out'));
  // A real socket says late that it closed.
  const dead = sockets[1]!;
  dead.close = () => void (dead.closed = true);
  await vi.advanceTimersByTimeAsync(15_000);
  await hung;
  expect(dead.closed).toBe(true);

  const connected = again ? client.connectNow() : vi.advanceTimersByTimeAsync(15_000);
  await vi.advanceTimersByTimeAsync(0);
  expect(sockets).toHaveLength(3);
  await answer();
  await connected;
  expect(gap).toHaveBeenCalledOnce();

  dead.onopen?.();
  dead.onclose?.();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(dead.sent).toEqual([]);
  expect(client.connected).toBe(true);
  expect(sockets).toHaveLength(3);
  expect(gap).toHaveBeenCalledOnce();
});

it.each([
  { name: 'before it', during: false },
  { name: 'while it connects', during: true },
])('leaves a client closed on purpose $name closed', async ({ during }) => {
  const { client, sockets, answer } = await dropped();
  if (!during) client.disconnect();
  const refused = expect(client.connectNow()).rejects.toBeInstanceOf(NotSentError);
  if (during) {
    client.disconnect();
    await answer();
  }
  await refused;
  const dialled = sockets.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sockets).toHaveLength(dialled);
  expect(client.connected).toBe(false);
});
