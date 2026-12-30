/** Where the focus goes when a bot's chat changes between its answers and its steps: the pressed button goes away. */
import { showActivityRow } from '@/features/session-panel/activity-source';
import { scrollToRow } from '@/features/session-panel/scroll-to-row';

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const threadOf = (element: Element): ParentNode => element.closest('[data-testid="chat-thread"]') ?? document;
const focusLost = () => document.activeElement === document.body;

interface Target {
  chatId: string;
  messageId: string;
  toolCallId?: string;
  /** Stops following the newest message, which would undo the scroll. */
  leaveTail?: () => void;
}

/** To the turn's first step; without a row for it, to the way back, with the turn in view. */
export async function goToSteps(from: HTMLElement, { chatId, messageId, toolCallId, leaveTail }: Target) {
  const thread = threadOf(from);
  const viewport = from.closest<HTMLElement>('[data-mf-chat-thread]');
  await nextFrame();
  if (toolCallId && (await showActivityRow(chatId, { messageId, toolCallId }, { open: false, focus: true }))) return;
  if (!focusLost()) return;
  thread.querySelector<HTMLElement>('[data-steps-back]')?.focus();
  if (!viewport) return;
  leaveTail?.();
  await scrollToRow(viewport, () =>
    [...viewport.querySelectorAll<HTMLElement>('[data-message-id]')].find((el) => el.dataset.messageId === messageId),
  );
}

/** To the button that opened the steps, else to the chat itself. */
export async function goToAnswers(from: HTMLElement, turnKey: string | undefined) {
  const thread = threadOf(from);
  await nextFrame();
  if (!focusLost()) return;
  const opener = [...thread.querySelectorAll<HTMLElement>('[data-see-steps]')].find(
    (el) => el.dataset.seeSteps === turnKey,
  );
  (opener ?? thread.querySelector<HTMLElement>('[data-mf-chat-thread]'))?.focus();
}
