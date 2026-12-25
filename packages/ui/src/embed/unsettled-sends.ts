import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { EmbedEarlierSend, EmbedUnsettledSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { keyedMessageId } from '@/features/chat/controller/keyed-message-id';

interface SendsState extends Pick<ChatThreadState, 'interactions' | 'pendingUserMessages'> {
  readonly messages: readonly { readonly id?: string }[];
}
/** `lost`: neither the daemon's queue nor its transcript shows it now. */
type Earlier = EmbedEarlierSend & { lost?: boolean };
type MessageIdOf = (key: string) => string | undefined;

/** How long the daemon may show a message in neither place while it moves from its queue to the transcript. */
export const MOVE_MS = 3_000;

/** Where the daemon shows the message that `key` sends, if it does. */
function placeOf({ interactions, messages }: SendsState, messageIdOf: MessageIdOf, key: string) {
  const id = messageIdOf(key);
  if (id === undefined) return undefined;
  if (Object.values(interactions.queued).some(({ messageId }) => messageId === id)) return 'queue';
  return messages.some((message) => message.id === id) ? 'transcript' : undefined;
}

/**
 * The sends that are not settled yet, by the daemon's word alone: an answer that the message is in, or its
 * queue or transcript showing the message. A written frame or a closed socket settles nothing. A `returned`
 * one is listed only as `delivered`.
 */
export function unsettledSends(
  state: SendsState,
  messageIdOf: MessageIdOf,
  earlier: readonly Earlier[] = [],
): EmbedUnsettledSend[] {
  const own = Object.values(state.pendingUserMessages).flatMap((pending): EmbedUnsettledSend[] => {
    const { clientId: id, idempotencyKey: key, inserted, status, deliveryUnknown } = pending;
    const place = key && placeOf(state, messageIdOf, key);
    if (!key || inserted || place === 'transcript') return [];
    if (place === 'queue') return [{ id, key, state: 'queued' }];
    return [{ id, key, state: status === 'pending' ? 'sending' : deliveryUnknown ? 'unknown' : 'refused' }];
  });
  const left = earlier.flatMap(({ id, key, lost, returned }): EmbedUnsettledSend[] => {
    if (placeOf(state, messageIdOf, key) === 'transcript') return returned ? [{ id, key, state: 'delivered' }] : [];
    return returned ? [] : [{ id, key, state: lost ? 'unknown' : 'queued' }];
  });
  return [...own, ...left];
}

export type FollowedController = Pick<AcpChatController, 'getState' | 'subscribeState'> & {
  subagentHistory: Pick<AcpChatController['subagentHistory'], 'around'>;
};

/** Reports a chat's unsettled sends as they change, for as long as its controller lives: also behind another chat. */
export class SendFollower {
  private readonly messageIds = new Map<string, string | undefined>();
  /** Messages the daemon has in history this page has not loaded. */
  private readonly older = new Set<string>();
  private asked = new Set<string>();
  private earlier: Earlier[] = [];
  private queueBefore: unknown;
  private open = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = '';

  constructor(
    private readonly controller: FollowedController,
    private readonly report: (sends: EmbedUnsettledSend[]) => void,
  ) {
    controller.subscribeState(() => this.publish());
  }

  /** The chat is on screen, and `earlier` are the sends of a page before this one. */
  show(earlier: readonly EmbedEarlierSend[] = []): void {
    this.open = true;
    this.queueBefore = this.controller.getState().interactions.queued;
    this.earlier = [...earlier];
    this.asked = new Set();
    this.last = '';
    this.publish();
  }

  /** Behind another chat its state stands still, so nothing more is concluded from it. */
  hide(): void {
    this.open = false;
    this.awaitMove();
  }

  /** The user took the message out of the daemon's queue. */
  removed(messageId: string): void {
    this.earlier = this.earlier.filter(({ key }) => this.messageIds.get(key) !== messageId);
    this.publish();
  }

  find(id: string): EmbedUnsettledSend | undefined {
    return unsettledSends(this.state(), this.messageIdOf).find((send) => send.id === id);
  }

  private state(): SendsState {
    const state = this.controller.getState();
    if (this.older.size === 0) return state;
    return { ...state, messages: [...state.messages, ...Array.from(this.older, (id) => ({ id }))] };
  }

  private publish(): void {
    const state = this.state();
    this.earlier = this.earlier.flatMap((send) => {
      if (send.id in state.pendingUserMessages) return [];
      const place = placeOf(state, this.messageIdOf, send.key);
      if (place === 'queue') return [{ id: send.id, key: send.key }];
      return place === 'transcript' && !send.returned ? [] : [send];
    });
    this.awaitMove();
    this.askForReturned();
    const sends = unsettledSends(state, this.messageIdOf, this.earlier);
    // Reported lost, it is back in the phone's composer: a later send of it is a send of this page.
    this.earlier = this.earlier.map((send) => (send.lost ? { id: send.key, key: send.key, returned: true } : send));
    const snapshot = JSON.stringify(sends);
    if (snapshot === this.last) return;
    this.last = snapshot;
    this.report(sends);
  }

  private awaitMove(): void {
    if (!this.missing().some(({ returned }) => !returned)) {
      clearTimeout(this.timer);
      this.timer = undefined;
      return;
    }
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      for (const send of this.missing()) if (!send.returned) void this.lookFor(send.key);
    }, MOVE_MS);
  }

  private askForReturned(): void {
    for (const { key, returned } of this.missing()) {
      if (!returned || this.asked.has(key) || !this.hasOlder()) continue;
      this.asked.add(key);
      void this.lookFor(key);
    }
  }

  /** Settles where a message is that the loaded history does not show. Without an answer nothing is concluded. */
  private async lookFor(key: string): Promise<void> {
    const messageId = this.messageIdOf(key);
    const inOlder = messageId !== undefined && this.hasOlder() ? await this.isInOlder(messageId) : false;
    if (inOlder === undefined) return;
    if (inOlder && messageId) this.older.add(messageId);
    const lost = !inOlder && this.missing().some((send) => send.key === key && !send.returned);
    if (lost) this.earlier = this.earlier.map((send) => (send.key === key ? { ...send, lost: true } : send));
    if (lost || inOlder) this.publish();
  }

  private hasOlder(): boolean {
    const { hasMore, detached } = this.controller.getState().historyWindow;
    return hasMore || detached !== undefined;
  }

  private async isInOlder(messageId: string): Promise<boolean | undefined> {
    try {
      const window = await this.controller.subagentHistory.around(messageId);
      return window ? !window.stale : undefined;
    } catch (error) {
      console.warn('[embed] could not look for an earlier message', error);
      return undefined;
    }
  }

  /** The earlier sends the loaded history and the queue do not show, once the daemon has said what they hold. */
  private missing(): Earlier[] {
    const { loadState, interactions } = this.controller.getState();
    if (!this.open || loadState.type !== 'ready' || interactions.queued === this.queueBefore) return [];
    const state = this.state();
    return this.earlier.filter(
      ({ key, lost }) => !lost && this.messageIdOf(key) !== undefined && !placeOf(state, this.messageIdOf, key),
    );
  }

  private readonly messageIdOf = (key: string): string | undefined => {
    if (!this.messageIds.has(key)) {
      this.messageIds.set(key, undefined);
      void keyedMessageId(this.controller.getState().chatId, key).then((id) => {
        this.messageIds.set(key, id);
        this.publish();
      });
    }
    return this.messageIds.get(key);
  };
}
