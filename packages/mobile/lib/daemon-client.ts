import type { DaemonEvent, ClientEvent } from '@qlan-ro/mainframe-types';
import { DaemonSocketProbe } from './daemon-socket-probe';
import { getToken, ensureAuthReady } from './auth';
import { useServersStore, type ServerStatus } from '../store/servers';

type EventHandler = (event: DaemonEvent) => void;
type ConnectionHandler = (connected: boolean) => void;

interface Target {
  id: string;
  host: string;
}

export class DaemonClient {
  private generation = 0;
  private resolvingToken = false;
  private readonly probe = new DaemonSocketProbe();
  private ws: WebSocket | null = null;
  private eventHandlers = new Set<EventHandler>();
  private connectionHandlers = new Set<ConnectionHandler>();
  private pendingMessages: string[] = [];
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private intentionalClose = false;
  private authRejected = false;
  private _connected = false;
  private currentServerId: string | null = null;
  private activeSubscriptions = new Set<string>();
  private subscribeAckWaiters = new Map<string, Array<() => void>>();

  get connected(): boolean {
    return this._connected;
  }

  /** Connect to a specific server: teardown, dial its host with its token, resubscribe. */
  async connectTo(target: Target): Promise<void> {
    this.teardown(false);
    const generation = this.generation;
    this.resolvingToken = true;
    this.currentServerId = target.id;
    this.authRejected = false;
    this.intentionalClose = false;
    this.publishStatus('connecting');

    const token = await getToken(target.id).finally(() => {
      if (generation === this.generation) this.resolvingToken = false;
    });
    if (generation !== this.generation) return;
    const wsBase = target.host.replace(/^http/, 'ws');
    const url = token ? `${wsBase}?token=${encodeURIComponent(token)}` : wsBase;
    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this._connected = true;
      this.reconnectAttempt = 0;
      this.publishStatus('connected');
      this.resubscribe();
      this.connectionHandlers.forEach((h) => h(true));
      this.flushPending();
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket) return;
      try {
        const data = JSON.parse(event.data as string) as DaemonEvent;
        if (this.probe.consume(socket, data)) return;
        if (data.type === 'subscribe:ack') {
          this.resolveSubscribeAck(data.chatId);
        }
        this.eventHandlers.forEach((h) => h(data));
      } catch {
        /* expected: ignore non-JSON frames */
      }
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.probe.cancel();
      this._connected = false;
      this.connectionHandlers.forEach((h) => h(false));
      if (this.intentionalClose || this.authRejected) return;
      this.publishStatus('unreachable');
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      /* onclose fires after this and drives reconnection */
    };
  }

  /** Compat entry: connect to the active server unless it is parked awaiting re-pair. */
  async connect(): Promise<void> {
    const generation = this.generation;
    await ensureAuthReady();
    if (generation !== this.generation) return;
    const { servers, activeId, status } = useServersStore.getState();
    const s = servers.find((x) => x.id === activeId);
    if (!s) return;
    if (status[s.id] === 'needs-repair') return;
    await this.connectTo({ id: s.id, host: s.host });
  }

  pause(): void {
    this.probe.cancel();
  }

  wake(): void {
    if (this.authRejected || this.resolvingToken) return;
    const socket = this.ws;
    if (socket?.readyState === WebSocket.CONNECTING) return;
    if (socket?.readyState === WebSocket.OPEN) {
      this.probe.start(socket, () => {
        if (this.ws === socket) this.reconnect();
      });
      return;
    }
    void this.connect().catch(() => {});
  }

  reconnect(): void {
    this.disconnect();
    this.connect().catch(() => {});
  }

  disconnect(): void {
    this.teardown(true);
  }

  /** The HTTP layer saw a 401 for the active server: park it until the user re-pairs. */
  markAuthRejected(): void {
    this.authRejected = true;
    this.publishStatus('needs-repair');
    this.teardown(true);
  }

  /** Drop queued subscriptions (used when switching servers so stale chat ids don't replay). */
  resetSubscriptions(): void {
    this.activeSubscriptions.clear();
  }

  onEvent(handler: EventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  onConnectionChange(handler: ConnectionHandler): () => void {
    this.connectionHandlers.add(handler);
    return () => this.connectionHandlers.delete(handler);
  }

  send(event: ClientEvent): void {
    const msg = JSON.stringify(event);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(msg);
    } else {
      this.pendingMessages.push(msg);
    }
  }

  subscribe(chatId: string): void {
    this.activeSubscriptions.add(chatId);
    this.send({ type: 'subscribe', chatId });
  }

  unsubscribe(chatId: string): void {
    this.activeSubscriptions.delete(chatId);
    this.send({ type: 'unsubscribe', chatId });
  }

  resumeChat(chatId: string): void {
    void (async () => {
      try {
        this.subscribe(chatId);
        await this.waitForSubscribeAck(chatId);
        // Lazy import: api.ts imports daemonClient, so a static import back would be a require cycle.
        const { resumeChatRest } = await import('./api');
        await resumeChatRest(chatId);
      } catch (err) {
        console.warn('[daemon-client] resumeChat failed', err);
      }
    })();
  }

  /**
   * Opening a chat on a daemon that honors transcript readiness: subscribe, then resolve once the daemon
   * has restored history and pending permissions (the remaining CLI warm-up continues there). Like the
   * desktop, the REST call does not wait for the subscribe ack; it does not depend on the socket.
   * Rejects when the request fails, so the caller can decide to attach anyway.
   */
  async resumeChatForViewing(chatId: string): Promise<void> {
    this.subscribe(chatId);
    const { resumeChatRest } = await import('./api');
    await resumeChatRest(chatId, { waitFor: 'transcript', initialWindow: true });
  }

  private resolveSubscribeAck(chatId: string): void {
    const waiters = this.subscribeAckWaiters.get(chatId);
    if (waiters) {
      this.subscribeAckWaiters.delete(chatId);
      waiters.forEach((resolve) => resolve());
    }
  }

  private waitForSubscribeAck(chatId: string, timeoutMs = 5000): Promise<void> {
    return new Promise((resolve) => {
      const arr = this.subscribeAckWaiters.get(chatId) ?? [];
      let settled = false;
      const settle = (): void => {
        if (settled) return;
        settled = true;
        // Remove this waiter so a timed-out resolver never leaks in the map.
        const cur = this.subscribeAckWaiters.get(chatId);
        if (cur) {
          const i = cur.indexOf(settle);
          if (i >= 0) cur.splice(i, 1);
          if (cur.length === 0) this.subscribeAckWaiters.delete(chatId);
        }
        resolve();
      };
      arr.push(settle);
      this.subscribeAckWaiters.set(chatId, arr);
      // Fail-open: never hang resume. A missed ack only happens on a broken
      // socket, where reconnect re-subscribes and the chat re-fetches via REST.
      setTimeout(settle, timeoutMs);
    });
  }

  private teardown(intentional: boolean): void {
    this.generation++;
    this.resolvingToken = false;
    this.probe.cancel();
    this.intentionalClose = intentional;
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    if (this._connected) {
      this._connected = false;
      this.connectionHandlers.forEach((h) => h(false));
    }
  }

  private publishStatus(status: ServerStatus): void {
    const id = this.currentServerId ?? useServersStore.getState().activeId;
    if (id) useServersStore.getState().setStatus(id, status);
  }

  private resubscribe(): void {
    for (const chatId of this.activeSubscriptions) {
      this.ws?.send(JSON.stringify({ type: 'subscribe', chatId }));
    }
  }

  private flushPending(): void {
    for (const msg of this.pendingMessages) {
      this.ws?.send(msg);
    }
    this.pendingMessages = [];
  }

  private scheduleReconnect(): void {
    if (this.authRejected) return;
    const delay = Math.min(500 * Math.pow(2, this.reconnectAttempt), 5000);
    this.reconnectAttempt++;
    this.reconnectTimeout = setTimeout(() => {
      const id = this.currentServerId;
      const target = useServersStore.getState().servers.find((s) => s.id === id);
      if (target) this.connectTo({ id: target.id, host: target.host }).catch(() => {});
    }, delay);
  }
}

export const daemonClient = new DaemonClient();
