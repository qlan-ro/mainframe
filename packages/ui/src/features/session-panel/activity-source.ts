import { findToolCall } from './activity-anchor';
import type { ActivitySource } from './activity-model';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { messageElement, waitForMessage } from '@/features/chat/find/daemon-highlights';
import { blockOf, findPassage, markPassage } from './passage';
import { scrollToRow } from './scroll-to-row';

/** Asks the transcript to mount a message; its `detail` is an `ActivityJump`. */
export const ACTIVITY_JUMP_EVENT = 'mainframe:activity-jump';

export interface ActivityJump {
  chatId: string;
  /** `itemId`: the item whose text is looked for (Find). */
  source: { messageId: string; toolCallId?: string; itemId?: string };
  /** The transcript leaves its scroll position alone until this settles. */
  settled?: Promise<void>;
}

/**
 * The transcript's side of the jump. A row, marker or card for a tool call
 * carries `data-activity-id` with the tool call's id; a row standing for
 * several calls lists them all, space-separated. A collapsed group that only
 * renders its rows once opened lists their ids in `data-activity-group`.
 */
type Anchor = 'activityId' | 'activityGroup';

const FLASH_MS = 2200;
/** Frames a folded turn, a group and a lazily rendered row get to appear. */
const REVEAL_FRAMES = 30;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function transcript(chatId: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[data-mf-chat-thread]')].find(
    (el) => el.dataset.mfChatId === chatId,
  );
}

function findAnchor(chatId: string, anchor: Anchor, toolCallId: string): HTMLElement | undefined {
  const attribute = anchor === 'activityId' ? 'data-activity-id' : 'data-activity-group';
  return [...(transcript(chatId)?.querySelectorAll<HTMLElement>(`[${attribute}]`) ?? [])].find((el) =>
    el.dataset[anchor]?.split(' ').includes(toolCallId),
  );
}

/** Opens an anchor's own disclosure, the first one in it. */
function openDisclosure(anchor: HTMLElement): HTMLElement | null {
  const trigger = anchor.querySelector<HTMLElement>('[aria-expanded]');
  if (trigger?.getAttribute('aria-expanded') === 'false') trigger.click();
  return trigger;
}

async function revealRow(
  chatId: string,
  toolCallId: string,
  isCurrent: () => boolean,
): Promise<HTMLElement | undefined> {
  for (let frame = 0; frame < REVEAL_FRAMES && isCurrent(); frame++) {
    const row = findAnchor(chatId, 'activityId', toolCallId);
    if (row) return row;
    const group = findAnchor(chatId, 'activityGroup', toolCallId);
    if (group) openDisclosure(group);
    await nextFrame();
  }
  return undefined;
}

function highlight(element: HTMLElement): void {
  delete element.dataset.activityFlash;
  void element.offsetWidth; // restarts the animation on a second click
  element.dataset.activityFlash = '';
  setTimeout(() => delete element.dataset.activityFlash, FLASH_MS);
}

type LocatedSource = ActivityJump['source'];

/** The message a source is in, loading the history up to its call. Undefined when the history doesn't hold it. */
async function locateSource(chatId: string, { messageId, toolCallId }: ActivitySource) {
  if (messageId && messageElement(chatId, messageId)) return { messageId, toolCallId };
  const controller = chatControllerRegistry.get(chatId);
  const loaded = (): LocatedSource | undefined => {
    const messages = controller?.shownMessages ?? [];
    if (messageId && messages.some((message) => message.id === messageId)) return { messageId, toolCallId };
    return toolCallId ? findToolCall(messages, toolCallId) : undefined;
  };
  const target = toolCallId ?? messageId;
  if (!controller || !target) return messageId ? { messageId, toolCallId } : undefined;
  const found = loaded();
  if (found) return found;
  const generation = controller.historyGeneration;
  await controller.loadEarlier(target);
  const arrived = loaded();
  // A load stopped on the way (the session was left or reloaded) says nothing about what the history holds.
  if (!arrived && controller.historyGeneration !== generation)
    throw new Error('The session reloaded meanwhile. Try again.');
  return arrived;
}

function focusElement(element: HTMLElement): void {
  if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) element.tabIndex = -1;
  element.focus({ preventScroll: true });
}

/** Only the last jump asked for still opens rows, scrolls and takes focus. */
let latestJump = 0;

/** Drops the jump on its way, for an action that shows something else. */
export function cancelActivityJump(): void {
  latestJump++;
}

/**
 * True once the user writes something. A jump that had to load history lands
 * when they may be typing: it must not take their focus or their place.
 */
function watchForTyping(): { typed: () => boolean; stop: () => void } {
  let typed = false;
  const onInput = () => {
    typed = true;
  };
  document.addEventListener('beforeinput', onInput, true);
  document.addEventListener('input', onInput, true);
  return {
    typed: () => typed,
    stop: () => {
      document.removeEventListener('beforeinput', onInput, true);
      document.removeEventListener('input', onInput, true);
    },
  };
}

/** `missing`: the history doesn't hold it. `superseded`: something else was asked for, the user started typing, or the session was left. */
export type JumpOutcome = 'shown' | 'missing' | 'superseded';

async function showSource(
  chatId: string,
  { words, ...source }: LocatedSource & { words?: string },
  isCurrent: () => boolean,
  settled: Promise<void>,
): Promise<JumpOutcome> {
  const mount = () =>
    window.dispatchEvent(new CustomEvent<ActivityJump>(ACTIVITY_JUMP_EVENT, { detail: { chatId, source, settled } }));
  mount();
  const message = await waitForMessage(chatId, source.messageId);
  if (!isCurrent()) return 'superseded';
  if (!message) return 'missing';
  mount();
  const { toolCallId } = source;
  const revealed = toolCallId ? await revealRow(chatId, toolCallId, isCurrent) : undefined;
  const target = () =>
    (toolCallId ? findAnchor(chatId, 'activityId', toolCallId) : undefined) ?? messageElement(chatId, source.messageId);
  const trigger = revealed && openDisclosure(revealed);
  await nextFrame();
  if (!isCurrent()) return 'superseded';
  const landed = target() ?? message;
  const passage = () => findPassage(messageElement(chatId, source.messageId), words);
  const found = passage();
  if (!found || !markPassage(found, FLASH_MS)) highlight(blockOf(found) ?? landed);
  focusElement(trigger ?? landed);
  const viewport = transcript(chatId);
  if (viewport) await scrollToRow(viewport, () => (isCurrent() ? (blockOf(passage()) ?? target()) : undefined));
  // A row remounted on the way takes its focus with it.
  if (isCurrent() && document.activeElement === document.body) {
    const row = target();
    if (row) focusElement(row.querySelector<HTMLElement>('[aria-expanded]') ?? row);
  }
  return 'shown';
}

/**
 * Scrolls the transcript to an activity's row, opened and highlighted.
 * `onLocated` runs once its message is known, before anything moves.
 */
export async function jumpToActivitySource(
  chatId: string,
  source: ActivitySource,
  onLocated?: () => void,
): Promise<JumpOutcome> {
  const jump = ++latestJump;
  const typing = watchForTyping();
  const isCurrent = () => jump === latestJump && !typing.typed() && transcript(chatId) !== undefined;
  let settle = () => {};
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  try {
    const located = await locateSource(chatId, source);
    if (!isCurrent()) return 'superseded';
    if (!located) return 'missing';
    onLocated?.();
    return await showSource(chatId, { ...located, words: source.words }, isCurrent, settled);
  } catch (error) {
    if (!isCurrent()) return 'superseded';
    throw error;
  } finally {
    typing.stop();
    settle();
  }
}

/**
 * Brings a call's row into view where its message is loaded, highlighted, and
 * opened or focused when asked. Undefined when it has no row, or another jump
 * was asked for meanwhile. The scroll goes on after it resolves.
 */
export async function showActivityRow(
  chatId: string,
  source: LocatedSource & { toolCallId: string },
  { open, focus }: { open: boolean; focus: boolean },
): Promise<HTMLElement | undefined> {
  const jump = ++latestJump;
  const isCurrent = () => jump === latestJump && transcript(chatId) !== undefined;
  const { toolCallId } = source;
  window.dispatchEvent(new CustomEvent<ActivityJump>(ACTIVITY_JUMP_EVENT, { detail: { chatId, source } }));
  // A bot's chat may change to its steps, which draws its rows anew.
  await nextFrame();
  const row = await revealRow(chatId, toolCallId, isCurrent);
  if (!row) return undefined;
  const trigger = open ? openDisclosure(row) : row.querySelector<HTMLElement>('[aria-expanded]');
  await nextFrame();
  const viewport = transcript(chatId);
  if (!isCurrent() || !viewport) return undefined;
  highlight(row);
  if (focus) focusElement(trigger ?? row);
  void scrollToRow(viewport, () => (isCurrent() ? findAnchor(chatId, 'activityId', toolCallId) : undefined));
  return row;
}

/** Moves focus to the request this chat waits on. False when none is showing. */
export const focusPendingRequest = (chatId: string): boolean => focusRequestIn(transcript(chatId));

export function focusRequestIn(viewport: HTMLElement | undefined): boolean {
  const gate = viewport?.querySelector<HTMLElement>('[data-chat-gate]');
  const control = gate?.querySelector<HTMLElement>('button, input, textarea, [tabindex="0"]');
  control?.focus();
  return control != null;
}
