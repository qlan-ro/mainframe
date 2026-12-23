import { z } from 'zod';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

export const gateKinds = {
  tool: 'Tool request',
  question: 'User question',
  plan: 'Plan approval',
} as const;

export type GateKind = keyof typeof gateKinds;
export type RequestKind = GateKind | 'worktree';

const nouns: Record<RequestKind, string> = {
  tool: 'tool request',
  question: 'question',
  plan: 'plan',
  worktree: 'new worktree',
};

/** What a folded group holds, by kind: "2 tool requests, 1 question". */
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

export function groupRequests<T extends { chatId: string; time: number }>(items: readonly T[]): T[][] {
  const ordered = [...items].sort((a, b) => a.time - b.time);
  if (ordered.length <= 3) return ordered.map((item) => [item]);
  const groups = new Map<string, T[]>();
  for (const item of ordered) {
    const group = groups.get(item.chatId);
    if (group) group.push(item);
    else groups.set(item.chatId, [item]);
  }
  return Array.from(groups.values());
}
