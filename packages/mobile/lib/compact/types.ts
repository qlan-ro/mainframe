import type {
  CommandExecutionMetadata,
  DisplayContent,
  ToolCallResult,
  ToolCallStatus,
  ToolCallTiming,
  TranscriptPresentation,
} from '@qlan-ro/mainframe-types';

export type { ToolCallTiming };

/**
 * One tool call as the compact model reads it. `status` is the daemon's ACP lifecycle; `live` says the call
 * belongs to the turn that is still running, which is the only case a call with no lifecycle and no result
 * may be called "running" rather than "unknown".
 */
export interface CompactToolPart {
  readonly type: 'tool-call';
  readonly toolCallId: string;
  /** `Task` for a subagent launch (a `task_group`), whatever the provider titled it. */
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  readonly result?: ToolCallResult;
  readonly status?: ToolCallStatus;
  readonly timing?: ToolCallTiming;
  readonly codex?: CommandExecutionMetadata;
  readonly live: boolean;
}
export type CompactPart =
  | CompactToolPart
  | { readonly type: 'text'; readonly text: string; readonly running: boolean }
  | { readonly type: 'reasoning'; readonly text: string; readonly running: boolean }
  | { readonly type: 'image' }
  | { readonly type: 'other' };
export interface KeyedPart {
  readonly key: string;
  readonly part: CompactPart;
}
export type ToolKind =
  | 'read'
  | 'edit'
  | 'write'
  | 'glob'
  | 'grep'
  | 'list'
  | 'web-search'
  | 'fetch'
  | 'shell'
  | 'subagent'
  | 'mcp'
  | 'unknown';
export type ToolStatus = 'running' | 'success' | 'failed' | 'stopped' | 'declined' | 'awaiting-approval' | 'unknown';
export type DiffStats = { added: number; removed: number };

export interface CompactToolRow {
  type: 'tool';
  keys: string[];
  toolCallIds: string[];
  kind: ToolKind;
  status: ToolStatus;
  label: string;
  diff?: DiffStats;
  timing?: ToolCallTiming;
  reportedDurationMs?: number;
}
export type CompactRow =
  | CompactToolRow
  | { type: 'reasoning'; keys: string[]; running: boolean; label: 'Thinking' | 'Thought' }
  | { type: 'passthrough'; keys: string[] };

export interface ActivityMember extends KeyedPart {
  readonly messageId: string;
  /** Stable across item paging: names the block (and slice) the member shows, not its position. */
  readonly blockKey: string;
  readonly rootThreadId: string;
  readonly ancestors: readonly string[];
  readonly sourceMessageId?: string;
  readonly sourceBlockIndex?: number;
  readonly presentation?: TranscriptPresentation;
  readonly boundary?: boolean;
}
export interface ActivityGroup {
  readonly type: 'activity';
  readonly members: readonly ActivityMember[];
  readonly active: boolean;
}
export type ActivityEntry = ActivityGroup | { readonly type: 'standalone'; readonly member: ActivityMember };
export interface ActivityLabel {
  readonly identity: string;
  readonly text: string;
}
export type { DisplayContent };
