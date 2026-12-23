/** What a chat says of its Mac app, above its composer. Pure. */
import type { ComputerMode, ComputerQuestion, ComputerState, ComputerStopReason } from '@qlan-ro/mainframe-types';

export type ComputerNotice =
  /** The question is in the helper's own panel, so no client can answer it. `app` has the button that waits. */
  | { kind: 'waiting'; question: ComputerQuestion; app?: string }
  | { kind: 'active'; app: string; mode: ComputerMode }
  | { kind: 'ended'; text: string };

const STOPPED: Record<ComputerStopReason, string> = {
  person: 'You stopped Computer Use. The agent can ask again after your next message.',
  appQuit: 'The app quit, so Computer Use stopped. The agent can ask again.',
  appReplaced: 'The app was replaced, so Computer Use stopped. The agent can ask again.',
  screenLocked: 'The Mac’s screen was locked, so Computer Use stopped. The agent can ask again once it’s unlocked.',
  processEnded: 'This chat’s session ended, so Computer Use stopped. The agent can ask again.',
};

const DISCONNECTED = 'The helper disconnected, so Computer Use stopped. The agent can ask again once it’s back.';

/** What to approve, and on whose screen ("the Mac’s"). */
export function approveText(question: ComputerQuestion, whose: string, app?: string): string {
  const press = app ? `one press in ${app}` : 'one press';
  return `Approve ${question === 'press' ? press : 'an app'} on ${whose} screen`;
}

/** Nothing for a chat that has no app and asks for none: the settings say how the helper stands. */
export function computerNotice(state: ComputerState | undefined): ComputerNotice | null {
  switch (state?.state) {
    case 'waitingForApproval':
      return { kind: 'waiting', question: 'app' };
    case 'active':
      if (state.pressWaiting) return { kind: 'waiting', question: 'press', app: state.app.name };
      return { kind: 'active', app: state.app.name, mode: state.mode };
    case 'stopped':
      return { kind: 'ended', text: STOPPED[state.reason] ?? 'Computer Use stopped. The agent can ask again.' };
    case 'disconnected':
      return { kind: 'ended', text: DISCONNECTED };
    default:
      return null;
  }
}

/**
 * The endings somebody has read, by chat: the daemon keeps an ending until the chat asks again.
 * One comes back once the chat had an app or a question since.
 */
export function createReadEndings() {
  const read = new Map<string, string>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: (chatId: string) => read.get(chatId),
    dismiss(chatId: string, notice: ComputerNotice | null) {
      if (notice?.kind !== 'ended') return;
      read.set(chatId, notice.text);
      changed();
    },
    saw(chatId: string, state: ComputerState | undefined) {
      if (state && computerNotice(state)?.kind !== 'ended' && read.delete(chatId)) changed();
    },
  };
}
