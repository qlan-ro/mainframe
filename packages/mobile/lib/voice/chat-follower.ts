import {
  NotSentError,
  acpSocketUrl,
  promptRequest,
  type AcpFacadeClient,
  type ReplayCursor,
} from '@qlan-ro/mainframe-client-core';
import {
  PromptSubmissions,
  type PromptSubmission,
} from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import { ResumeCursorTracker } from '@qlan-ro/mainframe-client-core/controller/acp-resume-cursor';
import { readResumeMeta } from '@qlan-ro/mainframe-client-core/controller/acp-resume-request';
import { TranscriptConverter } from '@qlan-ro/mainframe-client-core/transcript/view-model/convert-acp-item';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { parseItemMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/parse-item-meta';
import type { VoiceChatSource, VoiceChatState } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import {
  isActiveTurnState,
  isIdleState,
  MAINFRAME_META_NAMESPACE,
  REVISION_REPLAY_CURSOR,
  type SessionUpdate,
} from '@qlan-ro/mainframe-types';
import { facadeClient } from '../acp-session';
import { getToken, normalizeUrl } from '../auth';
import { turnContext } from '../project-rules';
import type { Server } from '../../store/servers';
import type { ChatPlace } from './chat-place';

const RETRY_MS = 3_000;
/** A worker that drops every line at once is not called back in a tight loop. */
const REDIAL_MS = 1_000;

interface FollowedChat {
  readonly server: Server;
  readonly chatId: string;
  /** Where the chat runs now. Rejects with `NotSentError` once it is gone. */
  readonly locate: () => Promise<ChatPlace>;
  /** Calls back when the chat may have moved, until unsubscribed. */
  readonly watch: (moved: () => void) => () => void;
  /** Whether the chat's worker can be reached right now. */
  readonly onOnline: (online: boolean) => void;
}

/**
 * This phone's own line to one chat, apart from the transcript on screen, which follows whatever chat is
 * open. It holds little more than what came since voice started, and it leaves approvals to the screen.
 */
export class ChatFollower implements VoiceChatSource {
  readonly chatId: string;
  private client: AcpFacadeClient | null = null;
  /** Where the line goes. */
  private place: ChatPlace | null = null;
  private attached: Promise<AcpFacadeClient> | null = null;
  private items = new AcpItemAccumulator();
  /** The screen's reading of the items: a subagent, a system line or an error is not the agent's reply. */
  private readonly transcript = new TranscriptConverter(() => []);
  private readonly cursor = new ResumeCursorTracker();
  private begun = false;
  private live = false;
  /** Frames of a resume under way: only its reply says whether they are news or the whole history. */
  private resuming: SessionUpdate[] | null = null;
  /** The daemon asked for another resume. One that is under way may have been answered before that. */
  private stale = false;
  /** Sends without an answer. The line stays open for them after voice has left. */
  private unanswered = 0;
  private running = false;
  private waiting = false;
  private readonly listeners = new Set<() => void>();
  private readonly submissions = new PromptSubmissions(() => {
    if (!this.client) throw new NotSentError('The worker is not connected.');
    return this.client.prompts;
  });
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly followed: FollowedChat) {
    this.chatId = followed.chatId;
  }

  getState(): VoiceChatState {
    return { messages: this.messages(), running: this.running, waiting: this.waiting };
  }

  /** The transcript names a message by its container, and the answer to a send names it by its item. */
  private messages(): VoiceChatState['messages'] {
    const items = this.items.itemsInOrder;
    const sent = new Map(
      items.flatMap((item) => {
        if (item.kind !== 'message' || item.role !== 'user') return [];
        return [[parseItemMeta(item, MAINFRAME_META_NAMESPACE).containerId, item.id] as const];
      }),
    );
    return this.transcript
      .convert(items, () => new Date(0))
      .map((message) => {
        const id = message.role === 'user' ? sent.get(message.id) : undefined;
        return id === undefined ? message : { ...message, id };
      });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.reattach();
    const unwatch = this.followed.watch(() => void this.follow().catch(() => undefined));
    return () => {
      unwatch();
      this.listeners.delete(listener);
      this.leaveWhenDone();
    };
  }

  async submit(text: string, key: string): Promise<PromptSubmission> {
    this.unanswered++;
    try {
      const submission = await this.write(text, key);
      void submission.outcome.then(() => this.answered());
      return submission;
    } catch (error) {
      this.answered();
      throw error;
    }
  }

  private async write(text: string, key: string): Promise<PromptSubmission> {
    const reach = () =>
      this.attach().catch(() => {
        throw new NotSentError('The worker could not be reached.');
      });
    await reach();
    // Without its place the words could go to where the chat no longer is.
    await this.follow().catch(() => {
      throw new NotSentError('The worker could not say where the session is.');
    });
    const client = await reach();
    const context = await turnContext(this.followed.server, this.place!.chat);
    const meta = { turnContext: { ...context, spoken: true } };
    return this.submissions.submit({
      ...promptRequest(this.chatId, text, meta, client.prompts.extensions, key),
      idempotencyKey: key,
    });
  }

  /** Gives up the line when the chat has moved since it was opened: the old one takes no more words. */
  private async follow(): Promise<void> {
    // It may have moved while the line was being opened.
    await this.attached?.catch(() => undefined);
    const { client, place } = this;
    if (!client || !place || !this.live) return;
    const now = await this.followed.locate();
    const moved = now.cwd !== place.cwd || now.chat.adapterId !== place.chat.adapterId;
    if (moved) this.renew(client);
  }

  private answered(): void {
    this.unanswered--;
    this.leaveWhenDone();
  }

  private leaveWhenDone(): void {
    if (this.listeners.size === 0 && this.unanswered === 0) this.disconnect();
  }

  async stop(): Promise<void> {
    (await this.attach()).cancel(this.chatId);
  }

  private attach(): Promise<AcpFacadeClient> {
    if (this.attached) return this.attached;
    const opening: Promise<AcpFacadeClient> = this.open(() => this.attached === opening).catch((error: unknown) => {
      if (this.attached === opening) this.unreachable();
      throw error;
    });
    this.attached = opening;
    return opening;
  }

  /** Keeps trying while voice is on: the worker may come back. */
  private unreachable(): void {
    this.disconnect();
    if (this.listeners.size === 0) return;
    this.followed.onOnline(false);
    this.reattach(RETRY_MS);
  }

  private reattach(delayMs = 0): void {
    const attach = () => void this.attach().catch(() => undefined);
    if (delayMs === 0) attach();
    else this.retry = setTimeout(attach, delayMs);
  }

  private async open(wanted: () => boolean): Promise<AcpFacadeClient> {
    const { server } = this.followed;
    const place = await this.followed.locate();
    const token = await getToken(server.id);
    if (!wanted()) throw new NotSentError('Voice left this chat.');
    const client = facadeClient(acpSocketUrl(normalizeUrl(server.host), place.chat.adapterId, token), () =>
      this.dropped(client),
    );
    this.client = client;
    this.place = place;
    this.listen(client);
    await client.ensureConnected();
    await this.resume(client);
    this.live = true;
    if (this.listeners.size > 0) this.followed.onOnline(true);
    return client;
  }

  /** The worker hung up. The client would redial without telling anyone that the worker is gone. */
  private dropped(client: AcpFacadeClient): void {
    if (client !== this.client || !this.live) return;
    this.disconnect();
    if (this.listeners.size > 0) this.reattach(REDIAL_MS);
  }

  private listen(client: AcpFacadeClient): void {
    const mine = (sessionId: string) => client === this.client && sessionId === this.chatId;
    client.onSessionUpdate((sessionId, update) => {
      if (!mine(sessionId)) return;
      if (this.resuming) this.resuming.push(update);
      else this.take([update]);
    });
    client.onCursor((sessionId, cursor) => mine(sessionId) && this.cursor.advanceFromNotification(cursor));
    client.onTranscriptCleared((sessionId) => {
      if (!mine(sessionId)) return;
      this.items = new AcpItemAccumulator();
      this.cursor.clearDurableCursor();
    });
    // The daemon's view changed under this line, which may stay silent until it is resumed.
    client.onResync((sessionId) => {
      if (!mine(sessionId)) return;
      this.stale = true;
      if (!this.resuming) this.resume(client).catch(() => this.renew(client));
    });
    client.onGap(() => this.renew(client));
  }

  /** The socket went quiet: a new line catches up from the last cursor. */
  private renew(client: AcpFacadeClient): void {
    if (client !== this.client) return;
    this.disconnect();
    if (this.listeners.size > 0) this.reattach();
  }

  private async resume(client: AcpFacadeClient): Promise<void> {
    do {
      if (this.stale) this.cursor.clearDurableCursor();
      this.stale = false;
      await this.resumeOnce(client);
    } while (this.stale);
  }

  /** Only a resume that asks for history is given a cursor, so the first one asks for the least there is. */
  private async resumeOnce(client: AcpFacadeClient): Promise<void> {
    const durable = this.cursor.getDurableCursor();
    const replayFrom: ReplayCursor = durable ? { type: REVISION_REPLAY_CURSOR, ...durable } : { type: 'start' };
    this.resuming = [];
    await client.resume({
      sessionId: this.chatId,
      cwd: this.place!.cwd,
      replayFrom,
      ...(!this.begun && { window: { containers: 1 } }),
      onReply: (response) => {
        const { fullReplay, cursor } = readResumeMeta(response);
        const frames = this.resuming ?? [];
        this.resuming = null;
        this.begun = true;
        if (fullReplay || !durable) this.items = new AcpItemAccumulator();
        this.cursor.commitReplyCursor(cursor);
        this.take(frames);
      },
    });
  }

  private take(updates: readonly SessionUpdate[]): void {
    for (const update of updates) {
      if (update.sessionUpdate === 'state_update') {
        this.running = isActiveTurnState(update) || !isIdleState(update);
        this.waiting = update.state === 'requires_action';
      } else this.items.apply(update);
    }
    this.listeners.forEach((listener) => listener());
  }

  /** The daemon keeps an unanswered approval open for the screen that shows it. */
  private disconnect(): void {
    clearTimeout(this.retry);
    this.attached = null;
    this.resuming = null;
    this.live = false;
    const { client } = this;
    this.client = null;
    client?.disconnect();
  }
}
