import { AcpFacadeClient } from '../../lib/acp/facade-client';
import type { AcpSocketLike } from '../../lib/acp/rpc-connection';
import { disposeChatSession } from '../../lib/acp/sessions';
import { transcriptReplayClients } from '../../lib/acp/replay-clients';

import handshake from './inventory-handshake.json';
import recordedHistory from './inventory-history.json';
import recordedLive from './inventory-live.json';

export const chatId = 'synthetic-transcript-benchmark';
export const liveCount = recordedLive.length;

const history = recordedHistory.map((frame) => JSON.stringify(frame));
const live = recordedLive.map((frame) => JSON.stringify(frame));

class ReplaySocket implements AcpSocketLike {
  onopen: AcpSocketLike['onopen'] = null;
  onmessage: AcpSocketLike['onmessage'] = null;
  onclose: AcpSocketLike['onclose'] = null;
  onerror: AcpSocketLike['onerror'] = null;

  constructor(private readonly history: string[]) {}

  receiveRaw(data: string) {
    this.onmessage?.({ data });
  }

  private receive(frame: unknown) {
    this.receiveRaw(JSON.stringify(frame));
  }

  close() {
    this.onmessage = null;
    this.onopen = null;
  }

  send(data: string) {
    const { id, method } = JSON.parse(data);
    if (method === 'initialize') {
      this.receive({ jsonrpc: '2.0', id, result: handshake.initialize });
    }
    if (method === 'session/resume') {
      this.receive({ jsonrpc: '2.0', id, result: handshake.resume });
      for (const entry of this.history) this.receiveRaw(entry);
    }
  }
}

export function createReplay() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const socket = new ReplaySocket(history);
  const client = new AcpFacadeClient('claude', {
    resolveUrl: async () => 'ws://synthetic.invalid',
    createSocket: () => {
      timer = setTimeout(() => socket.onopen?.(), 0);
      return socket;
    },
  });
  transcriptReplayClients.set(chatId, client);
  return {
    stream(rate: number, done: (elapsed: number) => void) {
      const start = performance.now();
      let index = 0;
      const interval = 1000 / rate;
      const delay = () => Math.round((index + 1) * interval) - Math.round(index * interval);
      const tick = () => {
        const tickStarted = performance.now();
        socket.receiveRaw(live[index++]);
        if (index === live.length) done(performance.now() - start);
        else timer = setTimeout(tick, Math.max(0, delay() - (performance.now() - tickStarted)));
      };
      timer = setTimeout(tick, delay());
    },
    close() {
      clearTimeout(timer);
      disposeChatSession(chatId);
      transcriptReplayClients.delete(chatId);
      client.disconnect();
    },
  };
}
