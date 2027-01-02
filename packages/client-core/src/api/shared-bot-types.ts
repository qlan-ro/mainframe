import type { Chat } from '@qlan-ro/mainframe-types';

export type BotSessionKind = 'direct' | 'consult';

export type BotSessionSummary = {
  id: string;
  membershipId: string;
  kind: BotSessionKind;
  /** The conversation's own title, once it has one. */
  title?: string;
  /** Absent when the worker's list doesn't report the state. */
  running?: boolean;
  waiting?: boolean;
  waitingReason?: Chat['waitingReason'];
  updatedAt: string;
};

export type BotRow = {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  complete: boolean;
  /** On a question: somebody stopped the run that answered it. An older worker never says. */
  stopped?: boolean;
};

export type BotPermission = { id: string; toolName: string };

/** What the tool would run with. */
export type ToolInput = Record<string, unknown>;

export type BotDecision = 'allow' | 'deny';

export type BotSession = BotSessionSummary & {
  running: boolean;
  waiting: boolean;
  permission?: BotPermission;
  /** Whether the reader may stop its run. An older worker never says. */
  canStop?: boolean;
  /** Names this state to the worker. */
  revision: string;
  rows: BotRow[];
};

/** Whoever started a conversation may stop its run, and so may the project owner, whom the worker knows from Cloud. */
export function mayStop(session: BotSession | undefined, mine: boolean) {
  return session?.canStop ?? mine;
}

export type BotMessage = { kind: BotSessionKind; audienceRevision: number; requestId: string; question: string };

export function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message && error.name !== 'AbortError' ? error.message : fallback;
}
