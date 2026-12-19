export type BotSessionKind = 'direct' | 'consult';

export type BotSessionSummary = { id: string; membershipId: string; kind: BotSessionKind; updatedAt: string };

export type BotRow = { id: string; role: 'user' | 'assistant' | 'tool'; text: string; complete: boolean };

export type BotPermission = { id: string; toolName: string };

export type BotDecision = 'allow' | 'deny';

export type BotSession = BotSessionSummary & {
  running: boolean;
  waiting: boolean;
  permission?: BotPermission;
  rows: BotRow[];
};

export type BotMessage = { kind: BotSessionKind; requestId: string; question: string };

export function createRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `bot-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message && error.name !== 'AbortError' ? error.message : fallback;
}
