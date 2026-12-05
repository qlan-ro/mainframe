/**
 * Session-transcript resolution client (todo #240).
 *
 * Batched on purpose: the `@` picker asks about every candidate session at
 * once, so offerability is settled before a row is drawn rather than per
 * keystroke. The daemon owns the adapter-aware lookup — the chat record's
 * stored transcript path is Claude-shaped for every adapter and must never be
 * trusted here.
 */
import type { ResolveTranscriptsResponse, TranscriptResolution } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createSessionTranscriptsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  function resolveSessionTranscripts(port: number, chatIds: string[]): Promise<TranscriptResolution[]> {
    const batches: Promise<ResolveTranscriptsResponse>[] = [];
    for (let start = 0; start < chatIds.length; start += 500) {
      batches.push(
        http.request<ResolveTranscriptsResponse>('POST', `${http.apiBase(port)}/api/session-transcripts/resolve`, {
          chatIds: chatIds.slice(start, start + 500),
        }),
      );
    }
    return Promise.all(batches).then((responses) => responses.flatMap((response) => response.resolutions));
  }

  return { resolveSessionTranscripts };
}
