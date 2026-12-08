import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../src/side-band/ws-client';

import { FakeWebSocket, createClient, lastSocket, openSocket } from './ws-client-fixtures';

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => FakeWebSocket.reset());

afterEach(() => {
  vi.useRealTimers();
});

describe('DaemonWsClient — H2: buffering while not OPEN', () => {
  it('buffers a send while CONNECTING and flushes it on onopen', () => {
    const client = createClient();
    client.setPort(31415);
    client.connect();

    const socket = lastSocket();
    // Still CONNECTING — send must NOT call socket.sendSpy yet.
    client.send({ type: 'subscribe', chatId: 'chat-1' });
    expect(socket.sendSpy).not.toHaveBeenCalled();

    // Open the connection → the pending frame should be flushed.
    openSocket(socket);
    expect(socket.sendSpy).toHaveBeenCalledOnce();
    expect(socket.sendSpy).toHaveBeenCalledWith(JSON.stringify({ type: 'subscribe', chatId: 'chat-1' }));
  });

  it('flushes multiple buffered messages in order on onopen', () => {
    const client = createClient();
    client.setPort(31415);
    client.connect();

    const socket = lastSocket();

    client.send({ type: 'subscribe', chatId: 'first' });
    client.send({ type: 'subscribe', chatId: 'second' });
    expect(socket.sendSpy).not.toHaveBeenCalled();

    openSocket(socket);

    expect(socket.sendSpy).toHaveBeenCalledTimes(2);
    expect(socket.sendSpy.mock.calls[0]?.[0]).toBe(JSON.stringify({ type: 'subscribe', chatId: 'first' }));
    expect(socket.sendSpy.mock.calls[1]?.[0]).toBe(JSON.stringify({ type: 'subscribe', chatId: 'second' }));
  });

  it('sends immediately when the socket is already OPEN', () => {
    const client = createClient();
    client.setPort(31415);
    client.connect();

    const socket = lastSocket();
    openSocket(socket);
    // Reset the spy so we only count the direct send below, not the flush.
    socket.sendSpy.mockClear();

    client.send({ type: 'unsubscribe', chatId: 'chat-2' });

    expect(socket.sendSpy).toHaveBeenCalledOnce();
    expect(socket.sendSpy).toHaveBeenCalledWith(JSON.stringify({ type: 'unsubscribe', chatId: 'chat-2' }));
  });
});

// ---------------------------------------------------------------------------
// H4 — envelope guard: only well-formed {type:string} objects reach handlers
// ---------------------------------------------------------------------------

describe('DaemonWsClient — H4: envelope guard on receive', () => {
  function setupConnectedClient(): {
    client: DaemonWsClient;
    socket: FakeWebSocket;
    handler: ReturnType<typeof vi.fn>;
  } {
    const client = createClient();
    client.setPort(31415);
    client.connect();

    const socket = lastSocket();
    openSocket(socket);

    const handler = vi.fn();
    client.onEvent(handler as (e: DaemonEvent) => void);
    return { client, socket, handler };
  }

  it('dispatches a well-formed event object with a string type to handlers', () => {
    const { socket, handler } = setupConnectedClient();

    socket.onmessage?.({ data: JSON.stringify({ type: 'chat.updated', chat: { id: 'c1' } }) });

    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith({ type: 'chat.updated', chat: { id: 'c1' } });
  });

  it('drops a valid JSON string (not an object) without calling handlers', () => {
    const { socket, handler } = setupConnectedClient();

    // '"just a string"' is valid JSON but not an object.
    socket.onmessage?.({ data: '"just a string"' });

    expect(handler).not.toHaveBeenCalled();
  });

  it('drops a JSON object missing the type field without calling handlers', () => {
    const { socket, handler } = setupConnectedClient();

    socket.onmessage?.({ data: JSON.stringify({ noType: 1 }) });

    expect(handler).not.toHaveBeenCalled();
  });

  it('drops a JSON object with a non-string type field without calling handlers', () => {
    const { socket, handler } = setupConnectedClient();

    socket.onmessage?.({ data: JSON.stringify({ type: 42 }) });

    expect(handler).not.toHaveBeenCalled();
  });

  it('drops unparseable JSON without throwing', () => {
    const { socket, handler } = setupConnectedClient();

    expect(() => {
      socket.onmessage?.({ data: 'not json at all{{{' });
    }).not.toThrow();

    expect(handler).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// H6 — stale-socket guard: a superseded socket's late frames are dropped
// ---------------------------------------------------------------------------

describe('DaemonWsClient — H6: stale-socket guard after reconnect', () => {
  it('drops a frame delivered by the old socket after reconnect, and delivers frames on the new socket', () => {
    const client = createClient();
    client.setPort(31415);
    client.connect();

    const oldSocket = lastSocket();
    openSocket(oldSocket);

    const handler = vi.fn();
    client.onEvent(handler as (e: DaemonEvent) => void);

    // Simulate a reconnect: the old socket goes away (closed) and a fresh
    // connect() call creates a new socket instance. `this.ws` now points at
    // the new socket, so the old socket's closure captured a `socket` that no
    // longer matches `this.ws`.
    oldSocket.readyState = FakeWebSocket.CLOSED;
    client.connect();
    const newSocket = lastSocket();
    expect(newSocket).not.toBe(oldSocket);
    openSocket(newSocket);

    // A late frame arrives via the OLD socket's onmessage — must be dropped.
    oldSocket.onmessage?.({ data: JSON.stringify({ type: 'chat.updated', chat: { id: 'stale' } }) });
    expect(handler).not.toHaveBeenCalled();

    // A frame on the NEW (current) socket must still be delivered normally.
    newSocket.onmessage?.({ data: JSON.stringify({ type: 'chat.updated', chat: { id: 'fresh' } }) });
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith({ type: 'chat.updated', chat: { id: 'fresh' } });
  });
});

it('ignores a synchronous close callback and a late open from the disconnected socket', () => {
  const client = createClient();
  client.setPort(31415);
  client.connect();
  const oldSocket = lastSocket();
  oldSocket.close.mockImplementation(() => oldSocket.onclose?.());
  const listener = vi.fn();
  client.subscribeConnection(listener);

  client.disconnect();
  expect(listener).toHaveBeenCalledOnce();

  client.connect();
  listener.mockClear();
  openSocket(oldSocket);
  expect(listener).not.toHaveBeenCalled();
  openSocket(lastSocket());
  expect(listener).toHaveBeenCalledOnce();
});
