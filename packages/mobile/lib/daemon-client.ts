import { DaemonWsClient } from '@qlan-ro/mainframe-client-core/side-band/ws-client';
import type { ClientSocket } from '@qlan-ro/mainframe-client-core';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { DaemonSocketProbe } from './daemon-socket-probe';
import { getToken, ensureAuthReady } from './auth';
import { isDisconnected, useServersStore, type ServerStatus } from '../store/servers';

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
  private client: DaemonWsClient | null = null;
  private socket: WebSocket | null = null;
  private eventHandlers = new Set<EventHandler>();
  private connectionHandlers = new Set<ConnectionHandler>();
  private authRejected = false;
  private _connected = false;
  private currentServerId: string | null = null;

  get connected(): boolean {
    return this._connected;
  }

  /** Connect to a specific server: teardown, dial its host with its token. */
  async connectTo(target: Target): Promise<void> {
    this.teardown();
    const generation = this.generation;
    this.resolvingToken = true;
    this.currentServerId = target.id;
    this.authRejected = false;
    this.publishStatus('connecting');

    const token = await getToken(target.id).finally(() => {
      if (generation === this.generation) this.resolvingToken = false;
    });
    if (generation !== this.generation) return;
    this.openClient(target, token);
  }

  private openClient(target: Target, token: string | null): void {
    const client = new DaemonWsClient(
      {
        getBaseUrl: () => target.host,
        getToken: () => token,
        createSocket: (url) => {
          this.socket = new WebSocket(url);
          return this.socket as unknown as ClientSocket;
        },
      },
      {
        subscribeTarget: () => () => {},
        isSeededTarget: () => true,
        schedule: (callback, delay) => {
          const timer = setTimeout(() => {
            const { activeId, servers } = useServersStore.getState();
            if (activeId === target.id && servers.some((server) => server.id === target.id)) callback();
          }, delay);
          return () => clearTimeout(timer);
        },
        warn: (message) => console.warn(message),
      },
    );
    this.client = client;
    client.setPort(0);
    client.onEvent((event) => {
      if (this.client !== client || this.probe.consume(client, event)) return;
      this.eventHandlers.forEach((handler) => handler(event));
    });
    client.subscribeConnection(() => {
      if (this.client !== client) return;
      const connected = client.connected;
      if (!connected && this.socket?.readyState !== WebSocket.CLOSED) return;
      this.probe.lost();
      this.publishStatus(connected ? 'connected' : 'unreachable');
      this.setConnected(connected);
    });
    client.connect();
  }

  /** Compat entry: connect to the active server unless it is parked awaiting re-pair. */
  async connect(): Promise<void> {
    const generation = this.generation;
    await ensureAuthReady();
    if (generation !== this.generation) return;
    const { servers, activeId, status } = useServersStore.getState();
    const s = servers.find((x) => x.id === activeId);
    if (!s) return;
    if (status[s.id] === 'needs-repair' || isDisconnected(s.id)) return;
    await this.connectTo({ id: s.id, host: s.host });
  }

  /** Resolves once every event the worker sent before now was handled. */
  async caughtUp(): Promise<void> {
    if (!this.client || !this._connected) throw new Error('The worker is not connected.');
    await this.probe.caughtUp(this.client);
  }

  pause(): void {
    this.probe.cancel();
  }

  wake(): void {
    if (this.authRejected || this.resolvingToken) return;
    const socket = this.socket;
    const client = this.client;
    if (socket?.readyState === WebSocket.CONNECTING) return;
    if (client && socket?.readyState === WebSocket.OPEN) {
      this.probe.start(client, () => {
        if (this.socket === socket) this.reconnect();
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
    this.teardown();
  }

  /** The HTTP layer saw a 401 for the active server: park it until the user re-pairs. */
  markAuthRejected(): void {
    this.authRejected = true;
    this.publishStatus('needs-repair');
    this.teardown();
  }

  onEvent(handler: EventHandler): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  onConnectionChange(handler: ConnectionHandler): () => void {
    this.connectionHandlers.add(handler);
    return () => this.connectionHandlers.delete(handler);
  }

  private teardown(): void {
    this.generation++;
    this.resolvingToken = false;
    this.probe.lost();
    const client = this.client;
    this.client = null;
    this.socket = null;
    client?.disconnect();
    this.setConnected(false);
  }

  private setConnected(connected: boolean): void {
    if (connected === this._connected) return;
    this._connected = connected;
    this.connectionHandlers.forEach((handler) => handler(connected));
  }

  private publishStatus(status: ServerStatus): void {
    const id = this.currentServerId ?? useServersStore.getState().activeId;
    if (id) useServersStore.getState().setStatus(id, status);
  }
}

export const daemonClient = new DaemonClient();
