import { resolveToolStatus } from './tool-status';
/** A message's visible parts as units; identity is kept per message (`TurnCache`). */
import { searchItemId } from '../../find/search-item';
import { partStatusOf } from '../part-status';
import { messageMeta, type TranscriptMessage, type TranscriptPartState } from '../transcript-message';
import { sourceIdentity } from '../transcript-presentation';
import { isMarkerTool } from './tool-kind';
import type { TurnScope, TurnUnit } from './types';

export { messageMeta };

const isBlank = (part: TranscriptPartState) => (part.type === 'text' || part.type === 'reasoning') && !part.text.trim();

/** Stable while the part is the same one: a tool call by its id, a part by its item's block, else by its place. */
function identity(part: TranscriptPartState, message: TranscriptMessage, index: number): string {
  if (part.type === 'tool-call') return `tool:${part.toolCallId}`;
  const meta = messageMeta(message);
  const key = meta?.partKeys?.[index];
  if (key !== undefined) return `part:${key}`;
  const source = meta?.partSources?.[index]?.[0];
  return source ? sourceIdentity(source) : `${part.type}:${index}`;
}

export function messageUnits(message: TranscriptMessage, scope: TurnScope): readonly TurnUnit[] {
  if (message.role !== 'assistant') return [];
  const meta = messageMeta(message);
  if (meta?.errorText) return [];
  return message.content.flatMap((original, index) => {
    const part = { ...original, status: partStatusOf(message, index, original) } as TranscriptPartState;
    if (isBlank(part)) return [];
    return [
      {
        key: JSON.stringify([scope.rootThreadId, scope.ancestors, message.id, identity(part, message, index)]),
        messageId: message.id,
        index,
        part,
        presentation: meta?.partSources?.[index]?.[0]?.presentation,
        itemId: searchItemId(part as Parameters<typeof searchItemId>[0]),
        stamp: meta?.partTurns?.[index],
      },
    ];
  });
}

const noRequests = new Set<string>();
export function isMarkerUnit({ part }: TurnUnit): boolean {
  if (part.type !== 'tool-call' || !isMarkerTool(part.toolName)) return false;
  return (
    !['Skill', 'CronDelete', 'Monitor'].includes(part.toolName) || resolveToolStatus(part, noRequests) !== 'success'
  );
}
export const isTextUnit = (unit: TurnUnit): boolean => unit.part.type === 'text' || unit.part.type === 'image';
