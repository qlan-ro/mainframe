/**
 * Computer Use (mirrors `mainframe-types/src/computer.rs`): an agent sees and
 * controls one Mac app a person approved in the signed helper.
 *
 * `GET /api/chats/:chatId/computer` returns a `ComputerState`, and
 * `POST /api/chats/:chatId/computer/stop` ends it. No route approves anything.
 */
export type ComputerMode = 'seeOnly' | 'seeAndControl';
export type ComputerPermission = 'screenRecording' | 'accessibility';

export interface ComputerApp {
  name: string;
  bundleId: string;
}

export type ComputerState =
  /** Switched off, or this chat or computer can't have it. */
  | { state: 'off' }
  | { state: 'helperMissing' }
  | { state: 'permissionMissing'; missing: ComputerPermission[] }
  /** The helper is connected and this chat has no app. */
  | { state: 'ready' }
  | { state: 'waitingForApproval' }
  | { state: 'active'; app: ComputerApp; mode: ComputerMode }
  /** Ended by a Stop, the person, the screen lock or the app going away. */
  | { state: 'stopped' }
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
