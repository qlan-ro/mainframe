/**
 * Computer Use (mirrors `mainframe-types/src/computer.rs`): an agent sees and
 * controls one Mac app a person approved in the signed helper.
 *
 * `GET /api/chats/:chatId/computer` returns a `ComputerState`, and
 * `POST /api/chats/:chatId/computer/stop` ends it. No route approves anything.
 *
 * `GET /api/computer/always-allowed` returns `AlwaysAllowedApp[]`, and
 * `DELETE /api/computer/always-allowed/:entryId` takes one back and returns the
 * rest. Both answer 503 while the helper isn't connected.
 */
export type ComputerMode = 'seeOnly' | 'seeAndControl';
/** `unknown` is one a newer helper needs. */
export type ComputerPermission = 'screenRecording' | 'accessibility' | 'unknown';

/** After `person`, the chat can't ask again before the person writes to it. */
export type ComputerStopReason = 'person' | 'appQuit' | 'appReplaced' | 'screenLocked' | 'processEnded';

export interface ComputerApp {
  name: string;
  bundleId: string;
}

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
  | { state: 'permissionMissing'; missing: ComputerPermission[] }
  /** The helper is connected and this chat has no app. */
  | { state: 'ready' }
  | { state: 'waitingForApproval' }
  | { state: 'active'; app: ComputerApp; mode: ComputerMode }
  | { state: 'stopped'; reason: ComputerStopReason }
  /** The helper went away while this chat was using it. */
  | { state: 'disconnected' };

/** The tools whose calls and results a transcript keeps only one line of. */
const PRIVATE_TOOLS: ReadonlySet<string> = new Set([
  'mcp__mainframe__computer_observe',
  'mcp__mainframe__computer_act',
]);

/** "Pressed Save in Notes" is such a call's whole result. */
export function isComputerRowTool(name: string): boolean {
  return PRIVATE_TOOLS.has(name);
}
