import { z } from 'zod';
import { STATE_WORDS } from '@/features/shared/StateWord';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

export const gateKinds = {
  tool: 'Tool request',
  question: 'User question',
  plan: 'Plan approval',
} as const;

export type GateKind = keyof typeof gateKinds;
export type RequestKind = GateKind | 'worktree';

/** As the sidebar and Home say it. */
export const gateWords: Record<GateKind, string> = {
  tool: STATE_WORDS.permission,
  question: STATE_WORDS.question,
  plan: STATE_WORDS.plan,
};

const nouns: Record<RequestKind, string> = {
  tool: 'tool request',
  question: 'question',
  plan: 'plan',
  worktree: 'new worktree',
};

/** What waits in the queue, by kind: "2 tool requests, 1 question". */
export function requestSummary(kinds: readonly RequestKind[]): string {
  return (Object.keys(nouns) as RequestKind[])
    .map((kind) => ({ noun: nouns[kind], count: kinds.filter((asked) => asked === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ noun, count }) => `${count} ${noun}${count === 1 ? '' : 's'}`)
    .join(', ');
}

export function gateKind(entry: ChatPermissionEntry): GateKind {
  if (!entry.synthesizedRequest) {
    if (entry.request.toolName === 'AskUserQuestion') return 'question';
    if (entry.request.toolName === 'ExitPlanMode') return 'plan';
  }
  return 'tool';
}

const simpleQuestionSchema = z.tuple([
  z.object({
    id: z.string().optional(),
    question: z.string().min(1),
    multiSelect: z.literal(false).optional(),
    options: z.array(z.object({ label: z.string().min(1) })).min(1),
  }),
]);

export function simpleQuestion(input: unknown) {
  const result = simpleQuestionSchema.safeParse(input);
  return result.success ? result.data[0] : undefined;
}

export function groupRequests<T extends { key: string; time: number }>(items: readonly T[], selected?: string) {
  const ordered = [...items].sort((a, b) => a.time - b.time);
  const current = ordered.find((item) => item.key === selected) ?? ordered[0];
  return { current, waiting: ordered.filter((item) => item !== current) };
}
