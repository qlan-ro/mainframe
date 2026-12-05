import type { TranscriptMessage, TranscriptPart, TranscriptPartStatus } from './transcript-message';

const complete = Object.freeze({ type: 'complete' } as const);
const running = Object.freeze({ type: 'running' } as const);
const incomplete = {
  cancelled: Object.freeze({ type: 'incomplete', reason: 'cancelled' } as const),
  length: Object.freeze({ type: 'incomplete', reason: 'length' } as const),
  'content-filter': Object.freeze({ type: 'incomplete', reason: 'content-filter' } as const),
  other: Object.freeze({ type: 'incomplete', reason: 'other' } as const),
  error: Object.freeze({ type: 'incomplete', reason: 'error' } as const),
};

export function partStatusOf(message: TranscriptMessage, index: number, part: TranscriptPart): TranscriptPartStatus {
  if (message.role !== 'assistant') return complete;
  if (part.type === 'tool-call') {
    const { approval } = part;
    const pending =
      ('interrupt' in part && part.interrupt != null) ||
      (approval != null && approval.approved === undefined && approval.resolution === undefined);
    return part.result === undefined || part.isPreliminary || pending ? message.status : complete;
  }
  if (message.status.type === 'running' && 'status' in part) {
    if (part.status?.type === 'running') return running;
    if (part.status?.type === 'complete') return complete;
    if (part.status?.type === 'incomplete') {
      const { reason } = part.status;
      return Object.prototype.hasOwnProperty.call(incomplete, reason) ? incomplete[reason] : incomplete.other;
    }
  }
  if (message.status.type === 'requires-action') return complete;
  return index === Math.max(0, message.content.length - 1) ? message.status : complete;
}
