import { HistoryStateSchema, MAINFRAME_META_NAMESPACE, RevisionCursorSchema } from '@qlan-ro/mainframe-types';
import { z } from 'zod';
import type { ReplayCursor } from '../../../lib/daemon/acp-client';
import type { AcpSessionClientPort } from './acp-session-attachment-types';

const ResumeMetaSchema = z
  .object({
    itemCount: z.number().int().optional(),
    fullReplay: z.boolean().optional(),
    cursor: RevisionCursorSchema.optional(),
    history: HistoryStateSchema.optional(),
  })
  .loose();

export interface ResumeOptions {
  bypassGuard?: boolean;
  suppressBackoffReset?: boolean;
  historyRetry?: true | string;
}

export async function requestResume(
  client: AcpSessionClientPort,
  chatId: string,
  cursor: ReplayCursor,
  options: ResumeOptions,
  window: Parameters<AcpSessionClientPort['resume']>[3],
) {
  const response =
    options.historyRetry !== undefined
      ? await client.resume(chatId, '', cursor, window, options.historyRetry)
      : window
        ? await client.resume(chatId, '', cursor, window)
        : await client.resume(chatId, '', cursor);
  const meta = ResumeMetaSchema.safeParse(response._meta?.[MAINFRAME_META_NAMESPACE]).data;
  return {
    full: cursor.type === 'start' || meta?.fullReplay === true,
    itemCount: meta?.itemCount ?? null,
    cursor: meta?.cursor ?? null,
    history: meta?.history,
  };
}
