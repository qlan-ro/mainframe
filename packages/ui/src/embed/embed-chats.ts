/**
 * The page's chat controllers. A chat left with a send stays: attached until its outcome comes, so a
 * success reconciles; detached while it failed, so reopening it shows the send with Retry.
 */
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';

type Controller = Pick<AcpChatController, 'getState' | 'subscribeState' | 'holdActive' | 'dispose'>;

interface Parked<C> {
  readonly controller: C;
  /** Stops following its sends and lets the attachment go: the reopened view holds it from here. */
  readonly unpark: () => void;
}

export function embedChats<C extends Controller>(create: (chatId: string) => C, show: (controller: C) => void) {
  let current: C | undefined;
  const parked = new Map<string, Parked<C>>();

  const park = (controller: C, hold: () => void) => {
    const { chatId } = controller.getState();
    let release: (() => void) | undefined = hold;
    const letGo = () => {
      release?.();
      release = undefined;
    };
    const follow = () => {
      if (parked.get(chatId) !== entry) return;
      const sends = Object.values(controller.getState().pendingUserMessages);
      if (sends.some(({ status }) => status === 'pending')) return;
      letGo();
      if (sends.length) return;
      parked.delete(chatId);
      stop();
      controller.dispose();
    };
    const stop = controller.subscribeState(() => queueMicrotask(follow));
    const entry: Parked<C> = {
      controller,
      unpark: () => {
        stop();
        letGo();
      },
    };
    parked.set(chatId, entry);
    follow();
  };

  return {
    open(chatId: string): C {
      if (current?.getState().chatId === chatId) return current;
      const previous = current;
      const reopened = parked.get(chatId);
      parked.delete(chatId);
      const next = reopened?.controller ?? create(chatId);
      // Held before its view goes, so a send on its way keeps the session attached meanwhile.
      const hold = previous?.holdActive();
      show(next);
      current = next;
      reopened?.unpark();
      if (previous && hold) park(previous, hold);
      return next;
    },
  };
}
