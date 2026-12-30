import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DaemonWsClient } from '../../src/side-band/ws-client';

import { FakeWebSocket, createClient, lastSocket, openSocket } from './ws-client-fixtures';

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => FakeWebSocket.reset());

afterEach(() => {
  vi.useRealTimers();
});

describe('DaemonWsClient — H5: file-watch API', () => {
  function setupConnectedClient(): {
    client: DaemonWsClient;
    socket: FakeWebSocket;
  } {
    const client = createClient();
    client.setPort(31415);
    client.connect();
    const socket = lastSocket();
    openSocket(socket);
    socket.sendSpy.mockClear();
    return { client, socket };
  }

  it('subscribeFile sends {type:"subscribe:file", path}', () => {
    const { client, socket } = setupConnectedClient();
    client.subscribeFile('/home/user/project/foo.ts');
    expect(socket.sendSpy).toHaveBeenCalledOnce();
    expect(socket.sendSpy).toHaveBeenCalledWith(
      JSON.stringify({ type: 'subscribe:file', path: '/home/user/project/foo.ts' }),
    );
  });

  it('subscribeFile includes projectId and chatId when provided', () => {
    const { client, socket } = setupConnectedClient();
    client.subscribeFile('src/index.ts', { projectId: 'proj-1', chatId: 'chat-1' });
    expect(socket.sendSpy).toHaveBeenCalledWith(
      JSON.stringify({ type: 'subscribe:file', path: 'src/index.ts', projectId: 'proj-1', chatId: 'chat-1' }),
    );
  });

  it('subscribeFile includes only projectId when chatId is omitted', () => {
    const { client, socket } = setupConnectedClient();
    client.subscribeFile('src/index.ts', { projectId: 'proj-1' });
    expect(socket.sendSpy).toHaveBeenCalledWith(
      JSON.stringify({ type: 'subscribe:file', path: 'src/index.ts', projectId: 'proj-1' }),
    );
  });

  it('unsubscribeFile sends {type:"unsubscribe:file", path}', () => {
    const { client, socket } = setupConnectedClient();
    client.unsubscribeFile('/home/user/project/foo.ts');
    expect(socket.sendSpy).toHaveBeenCalledOnce();
    expect(socket.sendSpy).toHaveBeenCalledWith(
      JSON.stringify({ type: 'unsubscribe:file', path: '/home/user/project/foo.ts' }),
    );
  });

  it('unsubscribeFile includes projectId and chatId when provided', () => {
    const { client, socket } = setupConnectedClient();
    client.unsubscribeFile('src/index.ts', { projectId: 'proj-1', chatId: 'chat-1' });
    expect(socket.sendSpy).toHaveBeenCalledWith(
      JSON.stringify({ type: 'unsubscribe:file', path: 'src/index.ts', projectId: 'proj-1', chatId: 'chat-1' }),
    );
  });

  it('invokes onFileChange listener using the resolved path from the ack', () => {
    const { client, socket } = setupConnectedClient();
    const requestedPath = '/home/user/project/foo.ts';
    const resolvedPath = '/private/home/user/project/foo.ts';

    const listener = vi.fn();
    client.onFileChange(requestedPath, listener);

    // Simulate the daemon ack that records the path mapping.
    socket.onmessage?.({
      data: JSON.stringify({ type: 'subscribe:file:ack', requestedPath, resolvedPath }),
    });

    // Simulate a file:changed arriving with the RESOLVED path.
    socket.onmessage?.({
      data: JSON.stringify({ type: 'file:changed', path: resolvedPath }),
    });

    expect(listener).toHaveBeenCalledOnce();
  });

  it('does NOT invoke the listener when file:changed carries an unrelated path', () => {
    const { client, socket } = setupConnectedClient();
    const requestedPath = '/home/user/project/foo.ts';
    const resolvedPath = '/private/home/user/project/foo.ts';

    const listener = vi.fn();
    client.onFileChange(requestedPath, listener);

    socket.onmessage?.({
      data: JSON.stringify({ type: 'subscribe:file:ack', requestedPath, resolvedPath }),
    });

    socket.onmessage?.({
      data: JSON.stringify({ type: 'file:changed', path: '/some/other/file.ts' }),
    });

    expect(listener).not.toHaveBeenCalled();
  });

  it('the returned unsubscribe fn stops further listener calls', () => {
    const { client, socket } = setupConnectedClient();
    const requestedPath = '/home/user/project/bar.ts';
    const resolvedPath = '/private/home/user/project/bar.ts';

    const listener = vi.fn();
    const unsubscribe = client.onFileChange(requestedPath, listener);

    socket.onmessage?.({
      data: JSON.stringify({ type: 'subscribe:file:ack', requestedPath, resolvedPath }),
    });

    // First fire — listener should run.
    socket.onmessage?.({ data: JSON.stringify({ type: 'file:changed', path: resolvedPath }) });
    expect(listener).toHaveBeenCalledOnce();

    // Unregister, then fire again — listener must NOT run.
    unsubscribe();
    socket.onmessage?.({ data: JSON.stringify({ type: 'file:changed', path: resolvedPath }) });
    expect(listener).toHaveBeenCalledOnce(); // still just once
  });

  // Daemon file subscriptions are per-connection state (WsFileWatch is wiped in
  // ws.on('close')). The client must re-send subscribe:file for every live watch
  // whenever a new socket opens, or file:changed silently stops after a reconnect.
  describe('resubscription across reconnects', () => {
    function reconnect(client: DaemonWsClient, oldSocket: FakeWebSocket): FakeWebSocket {
      oldSocket.readyState = FakeWebSocket.CLOSED;
      client.connect();
      const next = lastSocket();
      openSocket(next);
      return next;
    }

    it('re-sends subscribe:file for each live watch when a new socket opens', () => {
      const { client, socket } = setupConnectedClient();
      client.subscribeFile('src/a.ts', { projectId: 'p1', chatId: 'c1' });
      client.subscribeFile('/abs/b.ts');

      const next = reconnect(client, socket);

      expect(next.sendSpy.mock.calls.map((c) => c[0])).toEqual(
        expect.arrayContaining([
          JSON.stringify({ type: 'subscribe:file', path: 'src/a.ts', projectId: 'p1', chatId: 'c1' }),
          JSON.stringify({ type: 'subscribe:file', path: '/abs/b.ts' }),
        ]),
      );
    });

    it('does NOT resubscribe a watch that was unsubscribed before the reconnect', () => {
      const { client, socket } = setupConnectedClient();
      client.subscribeFile('src/a.ts', { projectId: 'p1' });
      client.unsubscribeFile('src/a.ts', { projectId: 'p1' });

      const next = reconnect(client, socket);

      expect(next.sendSpy.mock.calls.map((c) => c[0])).not.toContain(
        JSON.stringify({ type: 'subscribe:file', path: 'src/a.ts', projectId: 'p1' }),
      );
    });

    it('refcounts duplicate watches: one wire frame, survives one unsubscribe, dies on the last', () => {
      const { client, socket } = setupConnectedClient();
      client.subscribeFile('src/a.ts', { projectId: 'p1' });
      client.subscribeFile('src/a.ts', { projectId: 'p1' });
      // Only one subscribe frame goes over the wire.
      expect(socket.sendSpy).toHaveBeenCalledOnce();

      client.unsubscribeFile('src/a.ts', { projectId: 'p1' });
      // Still one holder — no unsubscribe frame yet, and the watch survives a reconnect.
      expect(socket.sendSpy).toHaveBeenCalledOnce();
      const second = reconnect(client, socket);
      expect(second.sendSpy.mock.calls.map((c) => c[0])).toContain(
        JSON.stringify({ type: 'subscribe:file', path: 'src/a.ts', projectId: 'p1' }),
      );

      second.sendSpy.mockClear();
      client.unsubscribeFile('src/a.ts', { projectId: 'p1' });
      // Last holder gone — unsubscribe frame sent, no resubscribe on the next socket.
      expect(second.sendSpy).toHaveBeenCalledWith(
        JSON.stringify({ type: 'unsubscribe:file', path: 'src/a.ts', projectId: 'p1' }),
      );
      const third = reconnect(client, second);
      expect(third.sendSpy.mock.calls.map((c) => c[0])).not.toContain(
        JSON.stringify({ type: 'subscribe:file', path: 'src/a.ts', projectId: 'p1' }),
      );
    });

    it('reports a file as changed once its watch is back, then keeps routing file:changed', () => {
      const { client, socket } = setupConnectedClient();
      const listener = vi.fn();
      client.subscribeFile('src/a.ts', { projectId: 'p1' });
      client.onFileChange('src/a.ts', listener);

      const next = reconnect(client, socket);
      next.onmessage?.({
        data: JSON.stringify({ type: 'subscribe:file:ack', requestedPath: 'src/a.ts', resolvedPath: '/real/a.ts' }),
      });
      expect(listener).toHaveBeenCalledOnce();

      next.onmessage?.({ data: JSON.stringify({ type: 'file:changed', path: '/real/a.ts' }) });
      expect(listener).toHaveBeenCalledTimes(2);
    });
  });

  // Fix 4: unsubscribeFile must clean up filePathMap to prevent stale routing
  it('unsubscribeFile removes the requestedPath entry from the internal path map', () => {
    const { client, socket } = setupConnectedClient();
    const requestedPath = '/home/user/project/stale.ts';
    const resolvedPath = '/private/home/user/project/stale.ts';

    const listener = vi.fn();
    client.onFileChange(requestedPath, listener);

    // Simulate ack — this populates filePathMap
    socket.onmessage?.({
      data: JSON.stringify({ type: 'subscribe:file:ack', requestedPath, resolvedPath }),
    });

    // Fire once — listener should run
    socket.onmessage?.({ data: JSON.stringify({ type: 'file:changed', path: resolvedPath }) });
    expect(listener).toHaveBeenCalledOnce();

    // Unsubscribe at the WS level — clears the map entry
    client.unsubscribeFile(requestedPath);

    // file:changed arrives again — must NOT route to the listener because the
    // mapping was removed (the filePathMap entry no longer exists)
    socket.onmessage?.({ data: JSON.stringify({ type: 'file:changed', path: resolvedPath }) });
    expect(listener).toHaveBeenCalledOnce(); // still just once
  });
});
