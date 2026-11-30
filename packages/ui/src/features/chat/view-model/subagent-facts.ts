import { z } from 'zod';
import { SubagentRowFactsSchema } from '@qlan-ro/mainframe-types';

const fact = z.object({ ...SubagentRowFactsSchema.shape, title: z.string().nullish() });

export function parseSubagentFact(value: unknown) {
  const parsed = fact.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** How many of a card's last steps a turn row carries (`subagentEarlierSteps` marks a card that had more), and the transcript draws. */
export const SUBAGENT_PREVIEW_STEPS = 3;

/** The id of the user turn a sub-agent card's `prompt` arg becomes. */
export const subagentPromptId = (toolCallId: string) => `${toolCallId}:prompt`;

/** Whether the transcript holds only the card's last steps: the rest come from its own history. */
export function hasEarlierSteps(part: { providerMetadata?: unknown }): boolean {
  return (
    (part.providerMetadata as { mainframe?: { earlierSteps?: boolean } } | undefined)?.mainframe?.earlierSteps === true
  );
}

export function subagentFact(part: { providerMetadata?: unknown }) {
  return (part.providerMetadata as { mainframe?: { subagentFact?: z.infer<typeof fact> } } | undefined)?.mainframe
    ?.subagentFact;
}

export function resumedAgentId(result: unknown): string | undefined {
  if (typeof result !== 'string' || !result.trimStart().startsWith('{')) return;
  try {
    const ack = JSON.parse(result);
    if (ack?.success === true && typeof ack.resumedAgentId === 'string') return ack.resumedAgentId || undefined;
  } catch {
    return;
  }
}

type CardPart = { providerMetadata?: unknown; result?: unknown; messages?: readonly { role: string }[] };

/**
 * Whether a card's steps can only come from its own history (todo #467): a
 * resumed agent, or a settled one whose saved facts are all the transcript
 * holds. A card the transcript holds steps for draws them, so one watched live
 * keeps its streamed steps when it settles, the same as a reopened card keeps
 * the last steps its row brought.
 */
export function stepsFromHistory(part: CardPart, settled: boolean): boolean {
  if (resumedAgentId(part.result)) return true;
  return settled && subagentFact(part) !== undefined && !(part.messages ?? []).some((step) => step.role !== 'user');
}
