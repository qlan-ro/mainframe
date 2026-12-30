import { inflateSync } from 'node:zlib';
import { rmSync } from 'node:fs';
import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import { assertOwnDaemon, daemonFetch, startDaemon, stopDaemon } from '../../fixtures/daemon.js';
import { writeWindowedHistoryRecording, WINDOWED_RECORDING_KEY } from '../../fixtures/windowed-history.js';
import { createHeadlessProject, cleanupHeadlessProject } from './headless-chat.js';
import { sendJson, collectFrames, closeSocket } from './raw-ws-client.js';
import { openSession, promptRequest } from './facade-protocol-support.js';

type MainframeMeta = { _meta?: Record<string, Record<string, unknown>> };

export async function seedWindowedHistory() {
  const recordingsDir = writeWindowedHistoryRecording();
  const daemon = await startDaemon({ recordingKey: WINDOWED_RECORDING_KEY, recordingsDir });
  let project: Awaited<ReturnType<typeof createHeadlessProject>> | undefined;
  try {
    project = await createHeadlessProject();
    const { ws: socket, sessionId: chatId } = await openSession(
      project.projectPath,
      {},
      { permissionMode: 'acceptEdits' },
    );
    try {
      const frames = collectFrames(socket);
      sendJson(socket, promptRequest(3, chatId, 'Fixture setup'));
      await frames.next((frame) => frame.id === 3);
      await frames.next((frame) => JSON.stringify(frame).includes('"state":"idle"'));
      await expect
        .poll(async () => {
          const response = await daemonFetch(`/api/chats/${chatId}`);
          expect(response.ok).toBe(true);
          const payload = (await response.json()) as { data: { claudeSessionId?: string; isRunning?: boolean } };
          return payload.data.claudeSessionId === 'windowed-reference-session' && payload.data.isRunning === false;
        })
        .toBe(true);
    } finally {
      await closeSocket(socket);
    }
    await stopDaemon(daemon, true);
    return { chatId, project, dataDir: daemon.testDataDir, recordingsDir };
  } catch (error) {
    await stopDaemon(daemon);
    cleanupHeadlessProject(project);
    rmSync(recordingsDir, { recursive: true, force: true });
    throw error;
  }
}

/** A binary history frame: ten header bytes, the id of the request it answers, then the deflated updates. */
export function readBinaryFrame(bytes: Buffer): { id: string; size: number } {
  const idEnd = 10 + bytes.readUInt16BE(8);
  return { id: bytes.toString('utf8', 10, idEnd), size: inflateSync(bytes.subarray(idEnd)).byteLength };
}

export class HistoryWire {
  legacy = false;
  uncompressedLegacy = false;
  private readonly replayListeners = new Set<() => void>();
  readonly replaysCompleted = new Map<string, number>();
  /** Older pages asked for, one after the other. */
  pageRequests = 0;
  /** Windows asked for around one message, which is how a jump far back loads. */
  aroundRequests = 0;
  readonly searchTotals = new Map<string, number>();
  resumeBytes = 0;
  holdPage = false;
  private pageIds = new Set<string>();
  private held: Array<() => void> = [];
  private readonly clients = new Set<WebSocketRoute>();

  async disconnect(): Promise<void> {
    await Promise.all([...this.clients].map((client) => client.close({ code: 4000, reason: 'QA reconnect' })));
    this.clients.clear();
  }

  resync(chatId: string): void {
    for (const client of this.clients) {
      client.send(JSON.stringify({ jsonrpc: '2.0', method: '_mainframe.dev/resync', params: { sessionId: chatId } }));
    }
  }

  release(): void {
    this.holdPage = false;
    for (const send of this.held.splice(0)) send();
  }

  waitForReplay(chatId: string, after: number): Promise<void> {
    if ((this.replaysCompleted.get(chatId) ?? 0) > after) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const check = () => {
        if ((this.replaysCompleted.get(chatId) ?? 0) <= after) return;
        clearTimeout(timeout);
        this.replayListeners.delete(check);
        resolve();
      };
      const timeout = setTimeout(() => {
        this.replayListeners.delete(check);
        reject(new Error('Measured resume did not complete'));
      }, 30_000);
      this.replayListeners.add(check);
    });
  }

  async install(page: Page): Promise<void> {
    await page.routeWebSocket('**/acp/**', (client) => this.connect(client));
  }

  private connect(client: WebSocketRoute): void {
    const searches = new Map<string, string>();
    this.clients.add(client);
    assertOwnDaemon();
    const server = client.connectToServer();
    client.onClose((_code, reason) => {
      this.clients.delete(client);
      void server.close({ code: 1000, reason });
    });
    client.onMessage((message) => {
      const frame = JSON.parse(message.toString()) as {
        id?: unknown;
        method?: string;
        params?: { capabilities?: MainframeMeta; query?: string };
      };
      if (this.legacy && frame.method === 'initialize') {
        const meta = frame.params?.capabilities?._meta?.['_mainframe.dev'];
        if (meta) {
          delete meta.windowedHistory;
          if (this.uncompressedLegacy) {
            delete meta.compressedReplay;
            delete meta.replayResultPreviews;
          }
        }
      }
      const page = frame.method === '_mainframe.dev/history_page';
      const around = frame.method === '_mainframe.dev/history_around';
      if (frame.method === '_mainframe.dev/history_search' && frame.params?.query) {
        searches.set(String(frame.id), frame.params.query);
      }
      if (page) this.pageRequests++;
      if (around) this.aroundRequests++;
      if (page || around) this.pageIds.add(String(frame.id));
      server.send(this.legacy ? JSON.stringify(frame) : message);
    });
    server.onMessage((message) => this.receive(client, message, searches));
  }

  private holds(id: string): boolean {
    return this.held.length > 0 || (this.holdPage && this.pageIds.has(id));
  }

  private receiveBinary(client: WebSocketRoute, bytes: Buffer): void {
    const { id, size } = readBinaryFrame(bytes);
    this.resumeBytes += size;
    if (this.holds(id)) this.held.push(() => client.send(bytes));
    else client.send(bytes);
  }

  private receive(client: WebSocketRoute, message: string | Buffer, searches: Map<string, string>): void {
    if (typeof message !== 'string') return this.receiveBinary(client, message);
    const frame = JSON.parse(message) as {
      id?: unknown;
      method?: string;
      params?: { sessionId?: string; update?: { sessionUpdate?: string } };
    };
    const query = searches.get(String(frame.id));
    if (query && !frame.method) {
      searches.delete(String(frame.id));
      const total = (frame as { result?: { total?: number } }).result?.total;
      if (total !== undefined) this.searchTotals.set(query, total);
    }
    const sessionId = frame.params?.sessionId;
    if (frame.params?.update?.sessionUpdate === 'replay_complete' && sessionId) {
      this.replaysCompleted.set(sessionId, (this.replaysCompleted.get(sessionId) ?? 0) + 1);
      for (const listener of this.replayListeners) listener();
    }
    const batch = frame as { params?: { data?: string; encoding?: string } };
    this.resumeBytes +=
      frame.method === '_mainframe.dev/replay_batch' && batch.params?.data
        ? inflateSync(Buffer.from(batch.params.data, 'base64')).byteLength
        : Buffer.byteLength(message);
    if (this.holds(String(frame.id))) {
      this.held.push(() => client.send(message));
    } else if (this.legacy && !frame.method) {
      const reply = frame as { result?: { capabilities?: MainframeMeta } };
      const capabilities = reply.result?.capabilities?._meta?.['_mainframe.dev'];
      if (capabilities) {
        delete capabilities.windowedHistory;
        delete capabilities.historySearch;
      }
      client.send(JSON.stringify(frame));
    } else client.send(message);
  }
}
