import { afterEach, expect, it, vi } from 'vitest';
import { RpcConnection } from '../rpc-connection';
import { FakeSocket } from './fake-socket';

afterEach(() => vi.useRealTimers());

it('prepares the reply destination before the next synchronous notification', async () => {
  const socket = new FakeSocket();
  const rpc = new RpcConnection('ws://test', () => socket);
  const open = rpc.open();
  socket.open();
  await open;
  let destination = 'old';
  const received: string[] = [];
  rpc.onNotification(() => received.push(destination));
  const reply = rpc.sendRequest('session/resume', {}, () => {
    destination = 'new';
  });
  socket.receive({ jsonrpc: '2.0', id: 1, result: {} });
  socket.receive({ jsonrpc: '2.0', method: 'session/update', params: {} });
  expect(received).toEqual(['new']);
  await reply;
  rpc.close();
});

it('rejects a failed synchronous setup and clears its request deadline', async () => {
  vi.useFakeTimers();
  const socket = new FakeSocket();
  const rpc = new RpcConnection('ws://test', () => socket);
  const open = rpc.open();
  socket.open();
  await open;
  const reply = rpc.sendRequest('session/resume', {}, () => {
    throw new Error('bad resume');
  });
  const rejected = expect(reply).rejects.toThrow('bad resume');
  socket.receive({ jsonrpc: '2.0', id: 1, result: {} });
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
  rpc.close();
});

it('clears the deadline and delivers failure when socket send throws', async () => {
  vi.useFakeTimers();
  const socket = new FakeSocket();
  const rpc = new RpcConnection('ws://test', () => socket);
  const open = rpc.open();
  socket.open();
  await open;
  socket.send = () => {
    throw new Error('socket failure');
  };
  const failed = vi.fn();
  await expect(rpc.sendRequest('session/resume', {}, undefined, failed)).rejects.toThrow('socket failure');
  expect(failed).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  rpc.close();
});
