/**
 * Agent orchestration over MCP (mirrors `mainframe-types/src/orchestration.rs`):
 * the delegated-task record the daemon's `mainframe` MCP server keeps for a
 * child chat an agent started with `delegate_task`.
 */

import type { EffortLevel } from './adapter.js';

export type TaskStatus = 'queued' | 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled' | 'interrupted';

export type TaskWorkState = 'working' | 'waiting_for_children' | 'result_available';

export type TaskRole = 'implementation' | 'research' | 'review' | 'design' | 'test' | 'general' | 'computer';

/** Where the parent's completion delivery stands. */
export type TaskDelivery = 'pending' | 'owed' | 'queued' | 'delivered' | 'acknowledged' | 'dropped';

export interface DelegatedTask {
  id: string;
  parentChatId: string;
  childChatId: string;
  clientRequestId?: string;
  title?: string;
  role: TaskRole;
  status: TaskStatus;
  depth: number;
  /** What the child was last told to run at; absent when unknown. */
  effort?: EffortLevel;
  summary?: string;
  error?: string;
  cancelReason?: string;
  delivery: TaskDelivery;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

/** A delegated child's task, as its `Chat.delegation` carries it. */
export interface ChatDelegation {
  taskId: string;
  role: TaskRole;
  status: TaskStatus;
  /** When it ended. */
  completedAt?: string;
}

/**
 * A message the daemon holds for a busy chat (`Chat.agentOutbox`); cancel one
 * with `DELETE /api/chats/:id/agent-outbox/:entryId`.
 */
export interface AgentOutboxEntry {
  entryId: string;
  fromChatId: string;
  preview: string;
  systemOriginated?: boolean;
  delivery?: 'delivering' | 'stalled';
}

const TERMINAL: ReadonlySet<TaskStatus> = new Set(['completed', 'failed', 'cancelled', 'interrupted']);

export function isTerminalTaskStatus(status: TaskStatus): boolean {
  return TERMINAL.has(status);
}
