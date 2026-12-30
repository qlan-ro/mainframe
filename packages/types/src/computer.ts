/**
 * Computer Use (mirrors `mainframe-types/src/computer.rs`): an agent sees and
 * controls one Mac app a person approved in the signed helper.
 *
 * `GET /api/computer` returns the `ComputerHost`,
 * `GET /api/chats/:chatId/computer` a chat's `ComputerState`, and
 * `POST /api/chats/:chatId/computer/stop` ends it. No route approves anything.
 *
 * `GET /api/computer/always-allowed` returns `AlwaysAllowedApp[]`, and
 * `DELETE /api/computer/always-allowed/:entryId` takes one back and returns the
 * rest. Both answer 503 while the helper isn't connected.
 */
export type ComputerMode = 'seeOnly' | 'seeAndControl';
/** `unknown` is one a newer helper needs. */
export type ComputerPermission = 'screenRecording' | 'accessibility' | 'unknown';

/**
 * After `person`, the chat can't ask again before the person writes to it. After `notAnswered`, a question for an app
 * ran out.
 */
export type ComputerStopReason = 'person' | 'appQuit' | 'appReplaced' | 'screenLocked' | 'processEnded' | 'notAnswered';

export interface ComputerApp {
  name: string;
  bundleId: string;
}

/** What a panel on the Mac's screen asks for: an app, or one press of a risky button in the app the chat has. */
export type ComputerQuestion = 'app' | 'press';

/** An app the person always allows, for every chat. Only the helper's panel adds one. */
export interface AlwaysAllowedApp {
  entryId: string;
  name: string;
  bundleId: string;
  /** Who signed the app. Absent when no known developer did: the entry then covers a single build. */
  signer?: string;
  mode: ComputerMode;
  /** Milliseconds since 1970. */
  allowedAt: number;
}

export type ComputerState =
  /** Switched off, or this chat or computer can't have it. */
  | { state: 'off' }
  | { state: 'helperMissing' }
  /** The helper speaks another version of the protocol. */
  | { state: 'helperIncompatible' }
  /** The person hasn't confirmed in the helper's panel that Computer Use is on. */
  | { state: 'unconfirmed' }
  | { state: 'permissionMissing'; missing: ComputerPermission[] }
  /** The helper is connected and this chat has no app. */
  | { state: 'ready' }
  | { state: 'waitingForApproval' }
  /** `pressWaiting`: one risky button waits for its own approval. */
  | { state: 'active'; app: ComputerApp; mode: ComputerMode; pressWaiting?: boolean }
  /** `app` is the name of the app the chat had, if it had one. */
  | { state: 'stopped'; reason: ComputerStopReason; app?: string }
  /** The helper went away while this chat was using it. */
  | { state: 'disconnected' };

/** Where Computer Use stands on a worker, whatever its chats do with it. */
export interface ComputerHost {
  /** Whether the worker can have it: a person's own Mac. */
  supported: boolean;
  /** Never a state of one chat's own app or question. */
  state: ComputerState;
}

/** The CLIs whose chats can use an app (mirrors `COMPUTER_USE_ADAPTERS`). */
export const COMPUTER_USE_ADAPTERS: readonly string[] = ['claude', 'codex'];

/** Gives one goal in one app to the model chosen in Settings, as a delegated task. */
export const COMPUTER_RUN_TOOL = 'mcp__mainframe__computer_run';

/** The tools whose calls and results a transcript keeps only one line of. */
const PRIVATE_TOOLS: ReadonlySet<string> = new Set([
  'mcp__mainframe__computer_observe',
  'mcp__mainframe__computer_act',
]);

/** "Pressed Save in Notes" is such a call's whole result. */
export function isComputerRowTool(name: string): boolean {
  return PRIVATE_TOOLS.has(name);
}
