import { expect, type Page } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { readBinaryFrame } from './windowed-history.js';

export class HistoryPerformanceWire {
  readonly replaysCompleted = new Map<string, number>();
  readonly resumeRequests = new Map<string, number>();
  resumeBytes = 0;

  constructor(readonly legacy: false | 'full' | 'uncompressed') {}

  async install(page: Page): Promise<void> {
    await page.addInitScript((legacy) => {
      const NativeSocket = window.WebSocket;
      window.WebSocket = class extends NativeSocket {
        send(data: Parameters<WebSocket['send']>[0]): void {
          if (!legacy || typeof data !== 'string') return super.send(data);
          const frame = JSON.parse(data) as {
            method?: string;
            params?: { capabilities?: { _meta?: Record<string, Record<string, unknown>> } };
          };
          const meta = frame.params?.capabilities?._meta?.['_mainframe.dev'];
          if (frame.method === 'initialize' && meta) {
            delete meta.windowedHistory;
            if (legacy === 'uncompressed') {
              delete meta.compressedReplay;
              delete meta.replayResultPreviews;
            }
          }
          super.send(JSON.stringify(frame));
        }
      };
    }, this.legacy);
    const cdp = await page.context().newCDPSession(page);
    cdp.on('Network.webSocketFrameReceived', ({ response }) => {
      if (response.opcode === 1) this.receive(response.payloadData);
      if (response.opcode === 2) this.resumeBytes += readBinaryFrame(Buffer.from(response.payloadData, 'base64')).size;
    });
    cdp.on('Network.webSocketFrameSent', ({ response }) => {
      if (response.opcode !== 1) return;
      const frame = JSON.parse(response.payloadData) as { method?: string; params?: { sessionId?: string } };
      const id = frame.params?.sessionId;
      if (frame.method === 'session/resume' && id) this.resumeRequests.set(id, (this.resumeRequests.get(id) ?? 0) + 1);
    });
    await cdp.send('Network.enable');
  }

  private receive(message: string): void {
    const frame = JSON.parse(message) as {
      method?: string;
      params?: { sessionId?: string; data?: string; update?: { sessionUpdate?: string } };
    };
    const params = frame.params;
    if (params?.update?.sessionUpdate === 'replay_complete' && params.sessionId) {
      const id = params.sessionId;
      this.replaysCompleted.set(id, (this.replaysCompleted.get(id) ?? 0) + 1);
    }
    this.resumeBytes +=
      frame.method === '_mainframe.dev/replay_batch' && params?.data
        ? inflateSync(Buffer.from(params.data, 'base64')).byteLength
        : Buffer.byteLength(message);
  }

  async waitForReplay(chatId: string, after: number): Promise<void> {
    await expect
      .poll(() => this.replaysCompleted.get(chatId) ?? 0, { timeout: this.legacy ? 120_000 : 30_000 })
      .toBeGreaterThan(after);
  }
}
