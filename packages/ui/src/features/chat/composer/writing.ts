/** Whether a message is being written: a request in its chat comes as one line then, and notices about other sessions wait. */
import { create } from 'zustand';

const JUST_TYPED_MS = 10_000;
const PAUSE_MS = 30_000;

const typedAt = new Map<string, number>();
let pause: ReturnType<typeof setTimeout> | undefined;

/** False again once the message is sent, the message box is left, or nothing was typed for half a minute. */
export const useIsWriting = create<boolean>(() => false);

/** The chats whose message box holds text. */
export const useWrittenIn = create<ReadonlySet<string>>(() => new Set());

export function noteText(chatId: string, written: boolean): void {
  const next = new Set(useWrittenIn.getState());
  if (written) next.add(chatId);
  else next.delete(chatId);
  useWrittenIn.setState(next, true);
  if (!written) endWriting();
}

export function noteTyping(chatId: string): void {
  typedAt.set(chatId, Date.now());
  clearTimeout(pause);
  pause = setTimeout(endWriting, PAUSE_MS);
  useIsWriting.setState(true);
}

export function endWriting(): void {
  clearTimeout(pause);
  useIsWriting.setState(false);
}

export const typedJustNow = (chatId: string): boolean => Date.now() - (typedAt.get(chatId) ?? 0) < JUST_TYPED_MS;
