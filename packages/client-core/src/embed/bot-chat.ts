import { z } from 'zod';
import { version } from './bars';

/** The chat a shared bot's events name. Its own ids belong to another worker. */
export const EMBED_BOT_CHAT = 'shared-bot';

/** A shared bot's conversation, in the rows the host read through Cloud. */
export const embedBotChat = z.object({
  id: z.string().min(1),
  name: z.string(),
  running: z.boolean(),
  /** What waits: a permission this reader can answer, or why they can't. */
  request: z
    .union([
      z.object({
        id: z.string().min(1),
        toolName: z.string(),
        /** Absent while the host reads it, null when it couldn't. */
        input: z.record(z.string(), z.unknown()).nullable().optional(),
        /** Counts up when an answer didn't arrive, which gives the card its buttons back. */
        attempt: z.number().int().nonnegative(),
      }),
      z.object({ note: z.string() }),
    ])
    .optional(),
  rows: z.array(
    z.object({
      id: z.string().min(1),
      role: z.enum(['user', 'assistant', 'tool']),
      text: z.string(),
      complete: z.boolean(),
      stopped: z.boolean().optional(),
    }),
  ),
});

/** What the reader decided about a shared bot's request, or that they want its details read again. */
export const embedBotAnswer = z.object({
  version,
  type: z.literal('bot-answer'),
  id: z.string().min(1),
  answer: z.enum(['allow', 'deny', 'reload']),
});
