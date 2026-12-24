/**
 * The controller's load pipeline — REST config seed (which names the adapter
 * profile), shared facade-client connect, and session-plane bind — deduped
 * by a single in-flight promise. Split from `acp-chat-controller.ts` along
 * the lifecycle seam: the controller keeps identity and dispatch; this owns
 * "how a chat becomes loaded".
 *
 * Attach is NOT part of load (D2 dormancy, todo #350 T33): a chat's config
 * loads regardless of whether it's the active thread, but the plane only
 * SUBSCRIBES (session/resume, listeners) when active. `load()` binds the
 * resolved client and, if the host is already active, attaches it too —
 * both inside the SAME deduped promise, so an `await load()` from any
 * caller (mount, a switch-back) sees a fully-settled result either way.
 * `loadState: 'ready'` therefore means "config seeded, client bound" — plus
 * "facade live" only when active; only the active thread renders, so an
 * inactive thread reading `ready` without a live stream is harmless.
 */
import type { Chat } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '../../../lib/daemon/active-daemon';
import type { ChatActionHost } from './chat-actions';
import { getChat, getChatWorkflowRuns } from '../../../lib/api/chats';
import { runAfterFirstPaint } from '@/lib/after-first-paint';
import type { AcpClientHandle } from './acp-chat-controller';
import { ReplayCancelledError } from '@qlan-ro/mainframe-client-core/controller/acp-replay-window';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { WorkflowRunsSlice } from '@qlan-ro/mainframe-client-core/controller/chat-workflow-runs';

export interface ChatLoaderHost {
  getPort(): number;
  getDaemonId(): string;
  /** A `__LOCALID_*` thread has no daemon chat yet — load is a no-op. */
  isLocalOnly(): boolean;
  isDisposed(): boolean;
  /** loadState already 'ready' — a non-forced load resolves immediately. */
  isReady(): boolean;
  hasFailed(): boolean;
  /** Whether this chat is the active thread right now (D2) — gates the attach half of load. */
  isActive(): boolean;
  workflowRuns(): WorkflowRunsSlice;
  dispatch(event: ChatStateEvent): void;
  /** Test seam — production resolves the shared per-profile client. */
  resolveClient(profile: string): AcpClientHandle;
  /** Bind the plane to the client — no subscription, no wire traffic. */
  bindPlane(client: AcpClientHandle): void;
  /** Stop streaming the chat on the bound client, as leaving its tab does. */
  unbindPlane(): void;
  /** Subscribe the plane (session/resume + listeners) — only while active. */
  reactivatePlane(client: AcpClientHandle, retryHistory?: boolean): Promise<void>;
}

export class ChatPlaneLoader {
  private loadPromise: Promise<void> | null = null;
  private client: AcpClientHandle | null = null;
  /** The adapter profile `client` serves, and the one the chat was last seen on. */
  private profile: string | null = null;
  private wanted: string | null = null;
  private moving: Promise<void> | null = null;
  private relocating: Promise<void> | null = null;
  private runsReads = 0;

  constructor(private readonly host: ChatLoaderHost) {}

  /** The last client bound during a successful load — null before the first load resolves. */
  getClient(): AcpClientHandle | null {
    return this.client;
  }

  /** Deduped by loadPromise; `force` re-runs it (extras.retry after a failed load). */
  load(force = false): Promise<void> {
    if (this.host.isLocalOnly()) return Promise.resolve();
    if (this.loadPromise && !force) return this.loadPromise;
    if (!force && this.host.isReady()) return Promise.resolve();

    const retryHistory = force && !this.host.isReady();
    this.host.dispatch({ type: 'history.loading' });

    const request = this.seedAndBind(retryHistory)
      .then(() => {
        if (this.loadPromise !== request) return;
        this.host.dispatch({ type: 'history.ready' });
      })
      .catch((error: unknown) => {
        if (this.loadPromise !== request) return;
        this.host.dispatch({ type: 'history.failed', error });
      })
      .finally(() => {
        if (this.loadPromise === request) this.loadPromise = null;
      });

    this.loadPromise = request;
    return request;
  }

  private async seedAndBind(retryHistory: boolean): Promise<void> {
    const host = this.host;
    const chat = await getChat(host.getPort(), host.getDaemonId());
    if (host.isDisposed()) return;
    if (chat) {
      host.dispatch({ type: 'chat.config.updated', chat });
      host.dispatch({ type: 'background.snapshot', tasks: chat.backgroundActivity?.tasks ?? [] });
    }
    this.seedWorkflowRuns();

    const profile = chat?.adapterId ?? 'claude';
    const client = host.resolveClient(profile);
    await client.ensureConnected();
    if (host.isDisposed()) return;
    this.bind(client, profile);
    if (host.isActive()) await this.subscribeWhileActive(client, retryHistory);
  }

  /**
   * The side-band started over. A workflow run that ended meanwhile is not announced again, so a loaded chat
   * re-reads the runs. A load that failed, or fails yet, runs again: the daemon can be reached now.
   */
  async catchUp(): Promise<void> {
    if (this.host.isReady()) return this.seedWorkflowRuns();
    await this.loadPromise;
    if (this.host.hasFailed() && !this.host.isDisposed()) await this.load();
  }

  /**
   * Workflow runs have no facade frame family; their disk backfill is a
   * dedicated REST read, deferred past the first paint so it does not compete with startup.
   * Only the latest read counts, and a run whose event came during it stays.
   */
  private seedWorkflowRuns(): void {
    const host = this.host;
    runAfterFirstPaint(() => {
      if (host.isDisposed()) return;
      const read = ++this.runsReads;
      const before = host.workflowRuns();
      void getChatWorkflowRuns(host.getPort(), host.getDaemonId())
        .then((runs) => {
          if (host.isDisposed() || read !== this.runsReads) return;
          const newer = Object.values(host.workflowRuns()).filter((run) => run !== before[run.taskId]);
          host.dispatch({ type: 'workflow.runs.seeded', runs: [...runs, ...newer] });
        })
        .catch((err: unknown) => console.warn('[acp-chat] workflow-runs seed failed', err));
    });
  }

  /**
   * The chat runs on `profile` now, and the daemon dropped it from every
   * connection of the old one: the plane moves to the new profile's client
   * and, while active, resumes there. The latest call wins; a load or move in
   * flight finishes first, and may already bind `profile` itself.
   */
  follow(profile: string): Promise<void> {
    this.wanted = profile;
    return this.settle();
  }

  private settle(): Promise<void> {
    const pending = this.loadPromise ?? this.moving;
    if (pending) return pending.then(() => this.settle());
    const profile = this.wanted;
    if (!this.client || !profile || profile === this.profile || this.host.isDisposed()) return Promise.resolve();
    const move = this.move(profile).finally(() => {
      if (this.moving === move) this.moving = null;
    });
    this.moving = move;
    return move;
  }

  /** A resume found the session gone from this profile, so the chat may run on another adapter now. */
  relocate(): Promise<void> {
    this.relocating ??= this.reread().finally(() => {
      this.relocating = null;
    });
    return this.relocating;
  }

  private async reread(): Promise<void> {
    const chat = await getChat(this.host.getPort(), this.host.getDaemonId()).catch(() => undefined);
    if (!chat || this.host.isDisposed() || chat.adapterId === this.profile) return;
    this.host.dispatch({ type: 'chat.config.updated', chat });
  }

  private async move(profile: string): Promise<void> {
    try {
      const client = this.host.resolveClient(profile);
      await client.ensureConnected();
      if (this.host.isDisposed()) return;
      this.bind(client, profile);
      if (!this.host.isActive()) return;
      await this.subscribeWhileActive(client, false);
      this.host.dispatch({ type: 'history.ready' });
    } catch (error) {
      if (!this.host.isDisposed()) this.host.dispatch({ type: 'history.failed', error });
    }
  }

  /** The old profile's client no longer streams the chat, so the plane leaves it before binding. */
  private bind(client: AcpClientHandle, profile: string): void {
    if (this.profile !== null && this.profile !== profile) this.host.unbindPlane();
    this.client = client;
    this.profile = profile;
    this.host.bindPlane(client);
  }

  /**
   * A cancelled replay is a superseded attach, not a failed load: a detach,
   * gap, or resync took over its window. The draft-to-remote handoff hits
   * this on a new chat — the draft item's cleanup deactivates the shared
   * controller mid-resume and the remote item reactivates it, piggybacking
   * on this same in-flight load — so re-subscribe while still active.
   * `reactivatePlane` is a no-op when a gap or resync left the plane
   * subscribed (their own resume carries on).
   */
  private async subscribeWhileActive(client: AcpClientHandle, retryHistory: boolean): Promise<void> {
    for (;;) {
      try {
        await this.host.reactivatePlane(client, retryHistory);
        return;
      } catch (error) {
        if (!(error instanceof ReplayCancelledError)) throw error;
        if (this.host.isDisposed() || !this.host.isActive()) return;
      }
    }
  }
}

export class ChatConfigReconciler {
  private readonly targetId = getActiveDaemon().id;
  private configVersion = 0;
  private modelRequests = 0;

  constructor(
    private readonly host: ChatActionHost,
    private readonly isDisposed: () => boolean,
  ) {}

  observe(event: ChatStateEvent): void {
    if (event.type === 'chat.config.updated') this.configVersion += 1;
  }

  /** `onAccepted` runs once the session took the pick, unless the chat, daemon or a newer pick moved on; the re-read follows. */
  async reconcile(chatId: string, request: () => Promise<Chat | undefined>, onAccepted?: () => void): Promise<void> {
    const matches = () =>
      !this.isDisposed() && this.host.getDaemonId() === chatId && getActiveDaemon().id === this.targetId;
    const usable = (chat: Chat | undefined): chat is Chat =>
      chat?.id === chatId &&
      typeof chat.adapterId === 'string' &&
      (chat.model === undefined || typeof chat.model === 'string');
    if (!matches()) return;
    const atStart = this.configVersion;
    const requestId = ++this.modelRequests;
    const response = await request();
    if (!matches()) return;
    if (requestId === this.modelRequests) onAccepted?.();
    // A response is only current when nothing else has changed or is changing the chat; otherwise ask the daemon.
    const current = this.configVersion === atStart && requestId === this.modelRequests && usable(response);
    const version = ++this.configVersion;
    const chat = current ? response : await getChat(this.host.getPort(), chatId);
    if (!matches() || this.configVersion !== version) return;
    if (!usable(chat)) throw new Error('Could not reload the chat configuration');
    this.host.dispatch({ type: 'chat.config.updated', chat });
  }
}
