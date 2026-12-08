import type { ClientEvent, DaemonEvent } from '@qlan-ro/mainframe-types';
import type { ClientEndpoint, ClientSocket } from '../endpoint';
import { FileWatchRegistry, type FileWatchContext } from './ws-file-watch-registry';

type EventHandler = (event: DaemonEvent) => void;
type ConnectionListener = () => void;
type FileChangeListener = () => void;

interface SideBandRuntime {
  subscribeTarget(listener: () => void): () => void;
  isSeededTarget(url: string): boolean;
  schedule(callback: () => void, delayMs: number): () => void;
  warn(message: string, detail?: unknown): void;
}

const OPEN = 1;
const CONNECTING = 0;

export class DaemonWsClient {
  private ws: ClientSocket | null = null;
  private port: number | null = null;
  private handlers = new Set<EventHandler>();
  private connectionListeners = new Set<ConnectionListener>();
  private pendingMessages: ClientEvent[] = [];
  private reconnectTimer: (() => void) | null = null;
  private reconnectAttempts = 0;
  private intentionalClose = false;
  /** Non-null while a connect() is deferred waiting for the target to be seeded. */
  private seedWaitUnsub: (() => void) | null = null;
  private fileWatch = new FileWatchRegistry();

  constructor(
    private readonly endpoint: ClientEndpoint,
    private readonly runtime: SideBandRuntime,
  ) {}

  /** Call once before connect() — the port comes from getDaemonPort() in the Tauri bridge. */
  setPort(port: number): void {
    this.port = port;
  }

  get connected(): boolean {
    return this.ws?.readyState === OPEN;
  }

  connect(): void {
    if (this.port == null) {
      this.runtime.warn('[ws-client] connect() called before setPort()');
      return;
    }
    if (this.ws?.readyState === OPEN || this.ws?.readyState === CONNECTING) return;
    this.intentionalClose = false;

    const baseUrl = this.endpoint.getBaseUrl();
    // Opening a socket to the port-zero startup placeholder violates desktop CSP.
    if (!this.runtime.isSeededTarget(baseUrl)) {
      this.connectWhenSeeded();
      return;
    }
    this.cancelSeedWait();
    const wsBase = baseUrl.replace(/^http/, 'ws');
    const token = this.endpoint.getToken();
    const url = token ? `${wsBase}?token=${encodeURIComponent(token)}` : wsBase;
    const socket = this.endpoint.createSocket(url);
    this.ws = socket;
    this.attachSocketHandlers(socket);
  }

  private attachSocketHandlers(socket: ClientSocket): void {
    socket.onopen = () => {
      if (socket !== this.ws) return;
      this.reconnectAttempts = 0;
      this.flushPending();
      this.resubscribeFiles();
      this.notifyConnectionListeners();
    };

    socket.onmessage = (ev) => {
      if (socket !== this.ws) return; // stale socket after reconnect
      let parsed: unknown;
      try {
        parsed = JSON.parse(ev.data as string);
      } catch (err) {
        this.runtime.warn('[ws-client] failed to parse event', err);
        return;
      }
      // Boundary guard: only dispatch well-formed events (object + string `type`)
      // to the reducers. We deliberately do NOT re-declare the daemon's full
      // `DaemonEvent` union here (single canonical type lives in mainframe-types;
      // the discriminated handler's default case covers unknown types) — this
      // just stops a malformed/non-object frame from reaching `h(data)`.
      if (typeof parsed !== 'object' || parsed === null || typeof (parsed as { type?: unknown }).type !== 'string') {
        this.runtime.warn('[ws-client] dropping malformed daemon event', parsed);
        return;
      }
      const data = parsed as DaemonEvent;
      this.handlers.forEach((h) => h(data));
      this.fileWatch.handleEvent(data);
    };

    socket.onclose = () => {
      if (socket !== this.ws) return;
      this.notifyConnectionListeners();
      if (!this.intentionalClose) this.scheduleReconnect();
    };

    socket.onerror = () => {
      if (socket !== this.ws) return;
      this.notifyConnectionListeners();
    };
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.cancelSeedWait();
    if (this.reconnectTimer) {
      this.reconnectTimer();
      this.reconnectTimer = null;
    }
    const socket = this.ws;
    this.ws = null;
    socket?.close();
    this.notifyConnectionListeners();
  }

  onEvent(handler: EventHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  subscribeConnection(listener: ConnectionListener): () => void {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  send(event: ClientEvent): void {
    if (this.ws?.readyState === OPEN) {
      this.ws.send(JSON.stringify(event));
      return;
    }
    // Never silently drop: a lost subscribe/unsubscribe frame silently
    // detaches the side-band stream. Buffer and let the (re)connection
    // flush it (`flushPending` runs on `onopen`).
    this.pendingMessages.push(event);
    this.kickReconnect();
  }

  /** A CONNECTING socket opens on its own; an absent/CLOSED one needs a kick. */
  private kickReconnect(): void {
    if (
      !this.intentionalClose &&
      this.port != null &&
      this.reconnectTimer == null &&
      this.ws?.readyState !== CONNECTING
    ) {
      this.connect();
    }
  }

  subscribe(chatId: string, offerSnapshotOnly = false): void {
    this.send({ type: 'subscribe', chatId, ...(offerSnapshotOnly ? { offerSnapshotOnly } : {}) });
  }

  unsubscribe(chatId: string): void {
    this.send({ type: 'unsubscribe', chatId });
  }

  /**
   * File watches are per-connection state on the daemon (wiped when the socket
   * closes), so subscribe/unsubscribe frames are NOT buffered like send():
   * the registry is replayed wholesale by resubscribeFiles() on every open.
   */
  subscribeFile(path: string, context?: FileWatchContext): void {
    const frame = this.fileWatch.subscribe(path, context);
    if (!frame) return;
    if (this.connected) {
      this.send(frame);
    } else {
      this.kickReconnect();
    }
  }

  unsubscribeFile(path: string, context?: FileWatchContext): void {
    const frame = this.fileWatch.unsubscribe(path, context);
    if (frame && this.connected) this.send(frame);
  }

  private resubscribeFiles(): void {
    for (const frame of this.fileWatch.replayFrames()) this.send(frame);
  }

  /** Register a listener for changes to `path`. Returns an unsubscribe fn. */
  onFileChange(path: string, listener: FileChangeListener): () => void {
    return this.fileWatch.addListener(path, listener);
  }

  private flushPending(): void {
    const queued = this.pendingMessages.splice(0);
    for (const ev of queued) this.send(ev);
  }

  private notifyConnectionListeners(): void {
    this.connectionListeners.forEach((fn) => fn());
  }

  /** Defer the connect until setActiveDaemon() delivers a seeded target. */
  private connectWhenSeeded(): void {
    if (this.seedWaitUnsub) return;
    // Ignore unseeded notifications: reacting to one would re-subscribe inside
    // setActiveDaemon's listener iteration (Sets visit entries added mid-loop).
    this.seedWaitUnsub = this.runtime.subscribeTarget(() => {
      if (!this.runtime.isSeededTarget(this.endpoint.getBaseUrl())) return;
      this.cancelSeedWait();
      this.connect();
    });
  }

  private cancelSeedWait(): void {
    this.seedWaitUnsub?.();
    this.seedWaitUnsub = null;
  }

  private scheduleReconnect(): void {
    this.reconnectAttempts++;
    const delay = Math.min(500 * 2 ** (this.reconnectAttempts - 1), 5000);
    this.reconnectTimer = this.runtime.schedule(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}
