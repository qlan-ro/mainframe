import {
  HistoryStateSchema,
  MAINFRAME_META_NAMESPACE,
  RevisionCursorSchema,
  type HistoryState,
  type ResumeSessionResponse,
  type RevisionCursor,
} from '@qlan-ro/mainframe-types';
import { z } from 'zod';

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

/** What a resume reply's `_meta["_mainframe.dev"]` says about the frames that preceded it. */
export interface ResumeReplyMeta {
  /** The daemon replayed everything, even for a cursor it could not honour. */
  fullReplay: boolean;
  itemCount: number | null;
  cursor: RevisionCursor | null;
  history: HistoryState | undefined;
}

export function readResumeMeta(response: ResumeSessionResponse): ResumeReplyMeta {
  const meta = ResumeMetaSchema.safeParse(response._meta?.[MAINFRAME_META_NAMESPACE]).data;
  return {
    fullReplay: meta?.fullReplay === true,
    itemCount: meta?.itemCount ?? null,
    cursor: meta?.cursor ?? null,
    history: meta?.history,
  };
}
