/**
 * The transcript's turn model. A turn is the agent's response to one user
 * message: its steps (`work`), the events that stay on the spine (`markers`)
 * and its final text (`answer`). Rows render per message, so a long turn stays
 * virtualized and a streamed chunk re-renders only the message it touched.
 */
import type {
  TaskStatus,
  TranscriptPresentation,
  TurnCompletion,
  TurnFacts,
  TurnItemMeta,
} from '@qlan-ro/mainframe-types';
import type { Completion } from './completions';
import type { ToolKind } from './tool-kind';
import type { AgentCallFacts } from '../agent-call-facts';
import type { ToolCallPartState, TranscriptMessage, TranscriptPartState } from '../transcript-message';

export type ToolPart = ToolCallPartState;
export type ToolStatus = 'running' | 'success' | 'failed' | 'stopped' | 'denied' | 'awaiting-approval' | 'unknown';
export type DiffStats = { added: number; removed: number };

export interface TurnScope {
  readonly rootThreadId: string;
  readonly ancestors: readonly string[];
  readonly pendingToolIds: ReadonlySet<string>;
  readonly isRunning?: boolean;
  /** The message the run in progress began after, null for none; absent when that was not seen. */
  readonly runAfter?: string | null;
  /** Whether these messages' work can still be going. Left out: yes. */
  readonly live?: boolean;
  /** The daemon's turn rows of a chat's own transcript, by turn id: the facts of a turn whose first item a window cut. */
  readonly rows?: ReadonlyMap<string, { readonly facts?: TurnFacts }>;
}

/** One visible part of one message. */
export interface TurnUnit {
  readonly key: string;
  readonly messageId: string;
  readonly index: number;
  readonly part: TranscriptPartState;
  readonly presentation?: TranscriptPresentation;
  /** The daemon's transcript item, when the part carries one. */
  readonly itemId?: string;
  /** The daemon's turn stamp of the item the part came from (todo #467). */
  readonly stamp?: TurnItemMeta;
}

/** How a part of a turn stands. `neutral`: nothing says how it ended. */
export type PartState = 'needs-you' | 'going' | 'error' | 'stopped' | 'finished' | 'neutral';

export type PartEnd = Extract<PartState, 'error' | 'stopped' | 'finished'>;

/** What a part's state is read from (`partState`). */
export interface PartEvidence {
  /** A pending request belongs to it. */
  readonly needsYou: boolean;
  /** The session runs and the part can belong to what it does, or it waits on the viewer. */
  readonly live: boolean;
  /** How it ended, when its own messages say. */
  readonly ended?: PartEnd;
}

export type ChildKind = 'agent' | 'workflow';

export interface TurnChild {
  readonly toolCallId: string;
  readonly kind: ChildKind;
  readonly status: ToolStatus;
  /** A delegated task's own chat, once the call returned. */
  readonly taskChatId?: string;
  readonly taskId?: string;
  /** How the task stood when its call returned: final for a call that waited. */
  readonly taskStatus?: TaskStatus;
  /** What a sub-agent's call says of it. */
  readonly call?: AgentCallFacts;
  /** A workflow run's background task, once the call returned. */
  readonly workflowTaskId?: string;
}

/** A private draft a step of the turn saved. */
export interface TurnDraft {
  readonly id: string;
  readonly title: string;
}

export interface Turn extends PartEvidence {
  readonly key: string;
  /** The agent writes in it, or waits on the viewer in it. */
  readonly running: boolean;
  /** A step's outcome is unknown, sub-agents aside. While its turn claims no end, it doesn't fold by itself. */
  readonly unclear: boolean;
  readonly durationMs?: number;
  readonly costUsd?: number;
  /** Where the turn ends, whichever message carries its footer. */
  readonly lastMessageId: string;
  readonly hasWork: boolean;
  /** Failed steps no later step made good. */
  readonly failed: readonly string[];
  /** What each failed step was, in `failed`'s order: the header names it ("1 command failed"). */
  readonly failedKinds: readonly ToolKind[];
  /** Failed steps a later step of the same tool and target made good. */
  readonly retried: readonly string[];
  /** Step outcomes in reverse call order, including children whose status can change. */
  readonly settledSteps: readonly {
    id: string;
    succeeded: boolean;
    failed: boolean;
    /** Failed tests that didn't pass since: another step's success says nothing about them. */
    stands?: boolean;
  }[];
  readonly children: readonly TurnChild[];
  readonly drafts?: readonly TurnDraft[];
  /** Keys of the work units, for the fold's interaction guard. */
  readonly workKeys: readonly string[];
}

/** What one assistant message contributes to its turn, in display order. */
export interface MessageSlice {
  readonly messageId: string;
  readonly turnKey: string;
  readonly work: readonly TurnUnit[];
  readonly markers: readonly TurnUnit[];
  readonly hiddenPromptEvent?: string;
  /** On a hidden prompt's reply that opens its turn: the work the hidden prompt says ended. */
  readonly opens?: readonly TurnCompletion[];
  readonly answer: readonly TurnUnit[];
  readonly startsAnswer?: boolean;
  /** The message that carries the turn's work row. */
  readonly header: boolean;
  /** The message that carries the turn's footer. */
  readonly footer: boolean;
  /**
   * Its message comes directly after the turn's previous one and nothing is drawn between them (no other message,
   * no event line, no time marker, no new part): a run of calls goes on from that message into this one.
   */
  readonly follows: boolean;
}

export interface LoadedSkill {
  readonly skillName: string;
  readonly path: string;
  readonly content: string;
}

export interface TurnModel {
  readonly turns: ReadonlyMap<string, Turn>;
  readonly slices: ReadonlyMap<string, MessageSlice>;
  /** Messages another element stands for: a skill's text, a task's result. */
  readonly absorbed: ReadonlySet<string>;
  /** Absorbed message → the calls whose rows or markers show it, in its own order. */
  readonly absorbedBy: ReadonlyMap<string, readonly string[]>;
  /** Delegated task → the status its latest delivered result carries. */
  readonly taskResults: ReadonlyMap<string, TaskStatus>;
  /** Skill tool call → the text the CLI loaded for it. */
  readonly skills: ReadonlyMap<string, LoadedSkill>;
  /** Launching call → how its work ended, for work that outlived its turn (`completions.ts`). */
  readonly completions: ReadonlyMap<string, Completion>;
  /**
   * The turn the transcript ends in, while it is in progress: the agent works or waits on the viewer in it, or a
   * prompt on its way has not opened the next one yet. It has no record and does not fold.
   */
  readonly runningKey?: string;
}

export type TranscriptMessages = readonly TranscriptMessage[];
