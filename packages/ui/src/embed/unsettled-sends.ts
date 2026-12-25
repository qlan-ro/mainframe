import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { EmbedUnsettledSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { keyedMessageId } from '@/features/chat/controller/keyed-message-id';

type SendsState = Pick<ChatThreadState, 'interactions' | 'messages' | 'pendingUserMessages'>;
/** A send of an earlier page, which the daemon had queued. `lost`: neither its queue nor the transcript shows it now. */
export type EarlierSend = Pick<EmbedUnsettledSend, 'id' | 'key'> & { lost?: boolean };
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
 * queue or transcript showing the message. A written frame or a closed socket settles nothing.
 */
export function unsettledSends(
  state: SendsState,
  messageIdOf: MessageIdOf,
  earlier: readonly EarlierSend[] = [],
): EmbedUnsettledSend[] {
  const own = Object.values(state.pendingUserMessages).flatMap((pending): EmbedUnsettledSend[] => {
    const { clientId: id, idempotencyKey: key, inserted, status, deliveryUnknown } = pending;
    const place = key && placeOf(state, messageIdOf, key);
    if (!key || inserted || place === 'transcript') return [];
    if (place === 'queue') return [{ id, key, state: 'queued' }];
    return [{ id, key, state: status === 'pending' ? 'sending' : deliveryUnknown ? 'unknown' : 'refused' }];
  });
  const left = earlier.filter(({ key }) => placeOf(state, messageIdOf, key) !== 'transcript');
  return [
    ...own,
    ...left.map(({ id, key, lost }) => ({ id, key, state: lost ? ('unknown' as const) : ('queued' as const) })),
  ];
}

type Controller = Pick<AcpChatController, 'getState' | 'subscribeState'>;

/** Reports a chat's unsettled sends as they change, for as long as its controller lives: also behind another chat. */
export class SendFollower {
  private readonly messageIds = new Map<string, string | undefined>();
  private earlier: EarlierSend[] = [];
  private queueBefore: unknown;
  private open = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = '';

  constructor(
    private readonly controller: Controller,
    private readonly report: (sends: EmbedUnsettledSend[]) => void,
  ) {
    controller.subscribeState(() => this.publish());
  }

  /** The chat is on screen, and `earlier` are the sends of a page before this one. */
  show(earlier: readonly EarlierSend[] = []): void {
    this.open = true;
    this.queueBefore = this.controller.getState().interactions.queued;
    this.earlier = [...earlier];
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
    return unsettledSends(this.controller.getState(), this.messageIdOf).find((send) => send.id === id);
  }

  private publish(): void {
    const state = this.controller.getState();
    this.earlier = this.earlier.filter(
      ({ id, key }) => !(id in state.pendingUserMessages) && placeOf(state, this.messageIdOf, key) !== 'transcript',
    );
    this.awaitMove();
    const sends = unsettledSends(state, this.messageIdOf, this.earlier);
    // Reported lost, it is the phone's again: a later send of it is a send of this page.
    this.earlier = this.earlier.filter(({ lost }) => !lost);
    const snapshot = JSON.stringify(sends);
    if (snapshot === this.last) return;
    this.last = snapshot;
    this.report(sends);
  }

  private awaitMove(): void {
    const missing = this.open ? this.missing() : [];
    if (missing.length === 0) {
      clearTimeout(this.timer);
      this.timer = undefined;
      return;
    }
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      const lost = new Set(this.missing().map(({ id }) => id));
      this.earlier = this.earlier.map((send) => (lost.has(send.id) ? { ...send, lost: true } : send));
      this.publish();
    }, MOVE_MS);
  }

  /** The earlier sends the daemon shows nowhere, once it has said what its queue holds. */
  private missing(): EarlierSend[] {
    const state = this.controller.getState();
    if (state.loadState.type !== 'ready' || state.interactions.queued === this.queueBefore) return [];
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
