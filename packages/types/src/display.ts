import type { ToolCallTiming } from './tool-call-timing.js';
import type { CommandExecutionMetadata } from './command-execution.js';
import type { DiffHunk, ToolResultImage } from './chat.js';
import type { ControlRequest } from './adapter.js';
import type { ClaudeWorkflowRun } from './claude-workflow.js';
import type { LeafContent } from './content.js';
import type { ProviderSwitchMarker } from './segment.js';

export interface AskUserQuestionAnswer {
  question: string;
  /** The Codex id of the question this answers; absent for Claude, whose question texts are unique. */
  questionId?: string;
  answer: string[];
  choices?: string[];
  other?: string;
  otherIndex?: number;
  preview?: string;
  notes?: string;
}

export interface ToolCallResult {
  content: string;
  isError: boolean;
  interrupted?: boolean;
  structuredPatch?: DiffHunk[];
  originalFile?: string;
  modifiedFile?: string;
  truncated?: boolean;
  fullBytes?: number;
  askUserQuestion?: AskUserQuestionAnswer[];
  images?: ToolResultImage[];
}

export interface ToolCategories {
  explore: Set<string>;
  hidden: Set<string>;
  progress: Set<string>;
  subagent: Set<string>;
}

export type DisplayContent =
  | LeafContent
  | {
      type: 'tool_call';
      timing?: ToolCallTiming;
      commandExecution?: CommandExecutionMetadata;
      id: string;
      name: string;
      input: Record<string, unknown>;
      category: 'default' | 'explore' | 'hidden' | 'progress' | 'subagent';
      result?: ToolCallResult;
      parentToolUseId?: string;
    }
  | { type: 'tool_group'; calls: DisplayContent[] }
  | {
      type: 'task_group';
      timing?: ToolCallTiming;
      agentId: string;
      taskArgs: Record<string, unknown>;
      calls: DisplayContent[];
      result?: ToolCallResult;
    }
  | {
      type: 'task_progress';
      items: Array<{
        timing?: ToolCallTiming;
        id: string;
        name: string;
        input: Record<string, unknown>;
        category: 'progress';
        result?: ToolCallResult;
      }>;
    }
  | { type: 'permission_request'; request: ControlRequest; parentToolUseId?: string }
  | { type: 'error'; message: string }
  | { type: 'compaction'; parentToolUseId?: string; compaction?: import('./compaction.js').CompactionMetadata }
  | { type: 'provider_switch'; marker: ProviderSwitchMarker };

export interface DisplayMessage {
  id: string;
  chatId: string;
  type: 'user' | 'assistant' | 'system' | 'error' | 'permission';
  content: DisplayContent[];
  timestamp: string;
  metadata?: Record<string, unknown>;
}

/**
 * GET /api/chats/:id/messages payload — `transcriptMissing` distinguishes a
 * genuinely empty thread from one whose CLI transcript was deleted from disk.
 */
export interface ChatHistoryPayload {
  messages: DisplayMessage[];
  transcriptMissing: boolean;
  workflowRuns: ClaudeWorkflowRun[];
}
