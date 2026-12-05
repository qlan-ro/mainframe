import type { DisplayContent, TranscriptPresentation } from '@qlan-ro/mainframe-types';
import type { NativePartSource } from '../acp/presentation-sources';
import type { ActivityGroup, ActivityMember } from './types';

export interface TurnScope {
  /** The chat's turn is running now (the daemon says working). */
  isRunning?: boolean;
  rootThreadId: string;
  ancestors: readonly string[];
  pendingToolIds: ReadonlySet<string>;
}
export interface SourceUnit extends ActivityMember {
  readonly key: string;
  /** The transcript block this unit shows; rendering and find hand it to the existing card routers. */
  readonly block: DisplayContent;
  readonly source?: NativePartSource;
  readonly turnKey?: string;
  readonly work: boolean;
  readonly final: boolean;
  readonly protected: boolean;
}
export interface DisplayUnit extends SourceUnit {
  readonly activity?: { group: ActivityGroup; members: readonly SourceUnit[] };
}
export type TurnTiming = NonNullable<TranscriptPresentation['timing']>;
export interface TurnDisclosure {
  readonly key: string;
  readonly workKeys: readonly string[];
  /** Identities of the activity members inside the folded work; an open one keeps the turn from folding. */
  readonly innerKeys: readonly string[];
  readonly firstWorkKey?: string;
  readonly available: boolean;
  readonly unsafe: boolean;
  readonly invalid: boolean;
  readonly activeAgent: boolean;
  readonly running: boolean;
  readonly timing?: TurnTiming;
}
export interface MessagePresentation {
  readonly messageId: string;
  /** The message produced no units of its own (empty or error): it renders as the plain transcript block. */
  readonly native: boolean;
  readonly units: readonly DisplayUnit[];
}
export interface TurnPresentation {
  readonly messages: readonly MessagePresentation[];
  readonly messagesById: ReadonlyMap<string, MessagePresentation>;
  readonly turns: ReadonlyMap<string, TurnDisclosure>;
  /** The display unit that shows each source unit (an activity group stands for all its members). */
  readonly unitOf: ReadonlyMap<string, DisplayUnit>;
  /** Every source unit an assistant message produced, by message id. */
  readonly sourcesByMessage: ReadonlyMap<string, readonly SourceUnit[]>;
}
export function turnKey(scope: TurnScope, presentation: TranscriptPresentation): string {
  // Led by the chat, as every key in the disclosure store is, so leaving the chat forgets its turns too.
  return `${scope.rootThreadId}|${JSON.stringify([
    scope.ancestors,
    presentation.provider,
    presentation.turnId,
    presentation.parentToolUseId,
  ])}`;
}
