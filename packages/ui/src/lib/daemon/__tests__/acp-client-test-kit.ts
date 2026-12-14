import type { ClientSocket } from '@qlan-ro/mainframe-client-core';
import { AcpFacadeClient } from '../acp-client';

export class FakeSocket implements ClientSocket {
  onopen: ClientSocket['onopen'] = null;
  onmessage: ClientSocket['onmessage'] = null;
  onclose: ClientSocket['onclose'] = null;
  onerror: ClientSocket['onerror'] = null;
  sent: { id?: number }[] = [];
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.closed = true;
    this.onclose?.();
  }
  receive(frame: object): void {
    this.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', ...frame }) });
  }
  /** Answers the newest request. */
  reply(answer: { result: unknown } | { error: unknown }): void {
    this.receive({ id: this.sent[this.sent.length - 1]!.id, ...answer });
  }
}

/** `flags` are the Mainframe capabilities, `session` the session capabilities' own `_mainframe.dev` data. */
export const initializeResult = (flags?: object, protocolVersion = 2, session?: object) => ({
  protocolVersion,
  info: { name: 'mainframe-daemon', version: '1.0.0' },
  capabilities: {
    session: session ? { _meta: { '_mainframe.dev': session } } : {},
    ...(flags && { _meta: { '_mainframe.dev': flags } }),
  },
});

/** A client over fake sockets. `dial` opens its next connection, up to the unanswered `initialize`. */
export function setupClient() {
  const sockets: FakeSocket[] = [];
  const createSocket = () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  };
  const client = new AcpFacadeClient('mock-cli', { url: () => 'ws://test/acp/mock-cli', createSocket });
  const dial = async () => {
    const done = client.ensureConnected();
    const socket = sockets[sockets.length - 1]!;
    socket.onopen?.();
    // The client sends `initialize` one microtask after the socket opens.
    await Promise.resolve();
    return { socket, done };
  };
  return { client, dial };
}

export async function connectedClient(flags?: object) {
  const { client, dial } = setupClient();
  const { socket, done } = await dial();
  socket.reply({ result: initializeResult(flags) });
  await done;
  return { client, socket, dial };
}
