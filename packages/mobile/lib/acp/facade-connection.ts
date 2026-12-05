import type {
  InitializeResponse,
  JsonRpcNotification,
  JsonRpcRequest,
  MainframeCapabilities,
} from '@qlan-ro/mainframe-types';
import { InitializeResponseSchema, PINNED_PROTOCOL_VERSION } from '@qlan-ro/mainframe-types';
import { initializeRequestMeta, parseCapabilities } from './capabilities';
import { HeartbeatWatchdog } from './heartbeat-watchdog';
import { RpcConnection, type AcpSocketFactory, type AcpSocketLike } from './rpc-connection';

export interface AcpFacadeClientDeps {
  resolveUrl: () => Promise<string>;
  createSocket?: AcpSocketFactory;
  clientInfo?: { name: string; version: string };
  onAuthRejected?: () => void;
}

interface ConnectionEvents {
  notification: (frame: JsonRpcNotification) => void;
  request: (frame: JsonRpcRequest) => void;
  generationChanged: (generation: number) => void;
}

export class FacadeConnection {
  private rpc: RpcConnection | null = null;
  private paused = false;
  private initialized = false;
  private watchdog: HeartbeatWatchdog | null = null;
  private capabilities: MainframeCapabilities | null = null;
  private connectPromise: Promise<InitializeResponse> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelayMs = 1000;
  private manuallyClosed = false;
  private authRejected = false;
  private generation = 0;
  private recoveryNotifiedGeneration = -1;
  private readonly gapListeners = new Set<() => void>();

  constructor(
    private readonly deps: AcpFacadeClientDeps,
    private readonly events: ConnectionEvents,
  ) {}

  get connectionGeneration(): number {
    return this.generation;
  }
  get mainframeCapabilities(): MainframeCapabilities | null {
    return this.capabilities;
  }
  get connected(): boolean {
    return this.initialized;
  }

  ensureConnected(): Promise<InitializeResponse> {
    this.manuallyClosed = false;
    this.authRejected = false;
    return this.connectPromise ?? this.connect();
  }

  connect(): Promise<InitializeResponse> {
    this.manuallyClosed = false;
    this.authRejected = false;
    this.clearReconnectTimer();
    const generation = this.replaceConnection();
    const attempt = this.handshake(generation).catch((error: unknown) => {
      if (generation === this.generation) {
        this.replaceConnection();
        this.connectPromise = null;
      }
      throw error;
    });
    this.connectPromise = attempt;
    return attempt;
  }

  private async handshake(generation: number): Promise<InitializeResponse> {
    const url = await this.deps.resolveUrl();
    this.assertCurrent(generation);
    const factory = this.deps.createSocket ?? ((value) => new WebSocket(value) as unknown as AcpSocketLike);
    const rpc = new RpcConnection(url, factory);
    this.rpc = rpc;
    this.wire(rpc, generation);
    await rpc.open();
    this.assertCurrent(generation);
    const result = await rpc.sendRequest('initialize', {
      protocolVersion: PINNED_PROTOCOL_VERSION,
      info: this.deps.clientInfo ?? { name: 'mainframe-mobile', version: '0.1.0' },
      _meta: initializeRequestMeta(),
    });
    this.assertCurrent(generation);
    const response = InitializeResponseSchema.parse(result);
    if (response.protocolVersion !== PINNED_PROTOCOL_VERSION) {
      throw new Error(`[acp] daemon negotiated an unsupported protocol version ${response.protocolVersion}`);
    }
    this.capabilities = parseCapabilities(response);
    this.initialized = true;
    this.reconnectDelayMs = 1000;
    this.watchdog = new HeartbeatWatchdog(this.capabilities?.heartbeatIntervalMs ?? 15_000, () => this.notifyGap());
    if (this.paused) this.watchdog.pause();
    this.watchdog.arm();
    return response;
  }

  private wire(rpc: RpcConnection, generation: number): void {
    const current = () => generation === this.generation && this.rpc === rpc;
    rpc.onNotification((frame) => {
      if (current() && this.initialized) this.events.notification(frame);
    });
    rpc.onRequest((frame) => {
      if (current() && this.initialized) this.events.request(frame);
    });
    rpc.onClose(() => {
      if (!current()) return;
      this.replaceConnection();
      this.scheduleReconnect();
    });
    rpc.onError((message) => {
      if (!current() || !/\b401\b/.test(message ?? '') || this.authRejected) return;
      this.authRejected = true;
      this.clearReconnectTimer();
      this.deps.onAuthRejected?.();
    });
  }

  private assertCurrent(generation: number): void {
    if (generation !== this.generation) throw new Error('[acp] connection attempt superseded');
  }

  private replaceConnection(): number {
    const old = this.rpc;
    this.generation += 1;
    this.rpc = null;
    this.initialized = false;
    this.capabilities = null;
    this.connectPromise = null;
    this.watchdog?.stop();
    this.watchdog = null;
    old?.close();
    this.events.generationChanged(this.generation);
    return this.generation;
  }

  disconnect(): void {
    this.manuallyClosed = true;
    this.clearReconnectTimer();
    this.replaceConnection();
  }

  pause(): void {
    this.paused = true;
    this.watchdog?.pause();
  }

  wake(): void {
    this.paused = false;
    if (this.authRejected) return;
    if (this.connected) {
      this.watchdog?.wake(() => {
        this.replaceConnection();
        this.recoverConnection();
      });
      return;
    }
    this.recoverConnection();
  }

  private recoverConnection(): void {
    const pending = this.ensureConnected();
    const attempt = this.generation;
    pending
      .then(() => {
        if (attempt !== this.generation || !this.connected || this.recoveryNotifiedGeneration === attempt) return;
        this.recoveryNotifiedGeneration = attempt;
        this.notifyGap();
      })
      .catch(() => {
        if (this.generation === attempt + 1 && !this.connectPromise) this.scheduleReconnect();
      });
  }

  requireConnection(): RpcConnection {
    if (!this.rpc || !this.initialized) throw new Error('[acp] not connected — call ensureConnected() first');
    return this.rpc;
  }

  observeHeartbeat(sequence: number): void {
    this.watchdog?.observe(sequence);
  }

  onGap(listener: () => void): () => void {
    this.gapListeners.add(listener);
    return () => this.gapListeners.delete(listener);
  }

  private notifyGap(): void {
    this.gapListeners.forEach((listener) => listener());
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.authRejected || this.manuallyClosed) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(delay * 2, 15_000);
    const generation = this.generation;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (generation !== this.generation) return;
      this.recoverConnection();
    }, delay);
  }
}
