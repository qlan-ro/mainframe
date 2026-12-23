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
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import type { VoiceChatSource, VoiceChatState } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import {
  isActiveTurnState,
  isIdleState,
  REVISION_REPLAY_CURSOR,
  type Chat,
  type SessionUpdate,
} from '@qlan-ro/mainframe-types';
import { facadeClient } from '../acp-session';
import { getToken, normalizeUrl } from '../auth';
import type { Server } from '../../store/servers';
import { voiceMessages } from './chat-messages';

const RETRY_MS = 3_000;

interface FollowedChat {
  readonly server: Server;
  readonly chat: Chat;
  readonly cwd: string;
  /** Whether the chat's worker can be reached right now. */
  readonly onOnline: (online: boolean) => void;
}

/**
 * This phone's own line to one chat, apart from the transcript on screen, which follows whatever chat is
 * open. It holds only what came since voice started, and it leaves approvals to the screen.
 */
export class ChatFollower implements VoiceChatSource {
  readonly chatId: string;
  private client: AcpFacadeClient | null = null;
  private attached: Promise<AcpFacadeClient> | null = null;
  private items = new AcpItemAccumulator();
  private readonly cursor = new ResumeCursorTracker();
  /** Frames of a resume under way: only its reply says whether they are news or the whole history. */
  private resuming: SessionUpdate[] | null = null;
  private running = false;
  private waiting = false;
  private readonly listeners = new Set<() => void>();
  private readonly submissions = new PromptSubmissions(() => {
    if (!this.client) throw new NotSentError('The worker is not connected.');
    return this.client.prompts;
  });
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly followed: FollowedChat) {
    this.chatId = followed.chat.id;
  }

  getState(): VoiceChatState {
    return { messages: voiceMessages(this.items.itemsInOrder), running: this.running, waiting: this.waiting };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.reattach();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.disconnect();
    };
  }

  async submit(text: string, key: string): Promise<PromptSubmission> {
    const client = await this.attach().catch(() => {
      throw new NotSentError('The worker could not be reached.');
    });
    const submission = this.submissions.submit({
      ...promptRequest(this.chatId, text, {}, client.prompts.extensions, key),
      idempotencyKey: key,
    });
    void submission.outcome.then(() => this.listeners.size === 0 && this.disconnect());
    return submission;
  }

  async stop(): Promise<void> {
    (await this.attach()).cancel(this.chatId);
  }

  private attach(): Promise<AcpFacadeClient> {
    this.attached ??= this.open().catch((error: unknown) => {
      this.disconnect();
      throw error;
    });
    return this.attached;
  }

  /** Keeps trying while voice is on: the worker may come back. */
  private reattach(): void {
    clearTimeout(this.retry);
    this.attach().then(
      () => this.followed.onOnline(true),
      () => {
        if (this.listeners.size === 0) return;
        this.followed.onOnline(false);
        this.retry = setTimeout(() => this.reattach(), RETRY_MS);
      },
    );
  }

  private async open(): Promise<AcpFacadeClient> {
    const { server, chat } = this.followed;
    const token = await getToken(server.id);
    const client = facadeClient(acpSocketUrl(normalizeUrl(server.host), chat.adapterId, token));
    this.client = client;
    this.listen(client);
    await client.ensureConnected();
    await this.resume(client);
    return client;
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
    // The socket went quiet, or was replaced: a new line catches up from the last cursor.
    client.onGap(() => {
      if (client !== this.client) return;
      this.disconnect();
      if (this.listeners.size > 0) this.reattach();
    });
  }

  private async resume(client: AcpFacadeClient): Promise<void> {
    const durable = this.cursor.getDurableCursor();
    const replayFrom: ReplayCursor | undefined = durable ? { type: REVISION_REPLAY_CURSOR, ...durable } : undefined;
    this.resuming = [];
    await client.resume({
      sessionId: this.chatId,
      cwd: this.followed.cwd,
      ...(replayFrom && { replayFrom }),
      onReply: (response) => {
        const { fullReplay, cursor } = readResumeMeta(response);
        const frames = this.resuming ?? [];
        this.resuming = null;
        if (fullReplay) this.items = new AcpItemAccumulator();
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
    const { client } = this;
    this.client = null;
    client?.disconnect();
  }
}
