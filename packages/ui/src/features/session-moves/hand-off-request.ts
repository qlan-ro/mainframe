/** Opens the one Hand off dialog, or the dialog that takes a chat over, from anywhere in the shell. */
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { MoveTarget } from '@qlan-ro/mainframe-types';
import type { HeldHandoff } from './held-handoffs';
import type { ChatOffer } from './use-chat-offer';

/** What the agent asked for with `chat_move_propose`. The owner can still pick someone else. */
export interface Suggestion {
  requestId: string;
  target: MoveTarget | null;
  nextStep: string | null;
}

/** What was chosen for a move that didn't go through. */
export interface EarlierChoice {
  workerId?: string;
  projectId: string;
  adapterId?: string;
  /** New files that stayed out of it. */
  leftOut?: string[];
  suggestion?: Suggestion;
}

export interface HandOffRequest {
  chatId: string;
  localId: string;
  title?: string;
  adapterId?: string;
  suggestion?: Suggestion;
  again?: EarlierChoice;
}

/** Somebody accepted the chat, but it holds something its sender has not seen. */
export interface CheckRequest {
  chatId: string;
  sent: ChatOffer;
}

export type HandOffDialogRequest =
  | { kind: 'hand-off'; request: HandOffRequest }
  | { kind: 'check'; request: CheckRequest }
  | { kind: 'take-over'; offer: CloudHandoffOffer };

export const handOffDialogs = new EventTarget();

const open = (detail: HandOffDialogRequest) => handOffDialogs.dispatchEvent(new CustomEvent('open', { detail }));

export const openHandOff = (request: HandOffRequest) => open({ kind: 'hand-off', request });
export const openCheck = (request: CheckRequest) => open({ kind: 'check', request });
export const openTakeOver = (offer: CloudHandoffOffer) => open({ kind: 'take-over', offer });
export const openTakenOver = (held: HeldHandoff) =>
  handOffDialogs.dispatchEvent(new CustomEvent('open-held', { detail: held }));
