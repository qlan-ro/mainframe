/** What a chat says of its Mac app, above its composer. Pure. */
import type { ComputerMode, ComputerQuestion, ComputerState, ComputerStopReason } from '@qlan-ro/mainframe-types';

export type ComputerNotice =
  /** The question is in the helper's own panel, so no client can answer it. `app` has the button that waits. */
  | { kind: 'waiting'; question: ComputerQuestion; app?: string }
  | { kind: 'active'; app: string; mode: ComputerMode }
  | { kind: 'ended'; text: string };

/** What Continue sends. The agent then asks for the app again, and the person approves it as before. */
export const CONTINUE_TEXT = 'Continue where you stopped.';

/** Why the chat lost `app`, or never got the one it asked for. */
function stoppedText(reason: ComputerStopReason, app: string | undefined): string {
  switch (reason) {
    case 'person':
      return app ? `You pressed Stop, so the agent lost ${app}` : 'You pressed Stop when it asked for an app';
    case 'appQuit':
      return `${app ?? 'The app'} quit, so the agent lost it`;
    case 'appReplaced':
      return `${app ?? 'The app'} was replaced, so the agent lost it`;
    case 'screenLocked':
      return app ? `The Mac was locked, so the agent lost ${app}` : 'The Mac was locked when it asked for an app';
    case 'processEnded':
      return `The agent’s session ended, so it lost ${app ?? 'its app'}`;
    case 'notAnswered':
      return 'Nobody answered when it asked for an app';
    default:
      return `The agent lost ${app ?? 'its app'}`;
  }
}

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
      return { kind: 'ended', text: stoppedText(state.reason, state.app) };
    case 'disconnected':
      return { kind: 'ended', text: 'The helper disconnected, so the agent lost its app' };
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
    /** What was meant to go on did not, so the ending shows again. */
    undo(chatId: string) {
      if (read.delete(chatId)) changed();
    },
    saw(chatId: string, state: ComputerState | undefined) {
      if (state && computerNotice(state)?.kind !== 'ended' && read.delete(chatId)) changed();
    },
  };
}
