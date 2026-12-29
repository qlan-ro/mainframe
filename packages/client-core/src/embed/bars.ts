/** What the app's own bars and the page tell each other: Find, and the pages open over the transcript. */
import { z } from 'zod';

export const EMBED_VERSION = 1;
export const version = z.literal(EMBED_VERSION);
export const chatId = z.string().regex(/^[a-zA-Z0-9_-]+$/);

/** The longest find query the page accepts; native find fields cap their input here. */
export const FIND_QUERY_MAX_LENGTH = 1000;

export const embedFindCommand = z.object({
  version,
  type: z.literal('find'),
  chatId,
  action: z.enum(['query', 'next', 'prev', 'close']),
  query: z.string().max(FIND_QUERY_MAX_LENGTH).optional(),
  /** A replayed query's 1-based match to land on again, as the page last reported it. */
  current: z.number().int().min(1).optional(),
});

export const embedFindState = z.object({
  version,
  type: z.literal('find-state'),
  chatId,
  available: z.boolean(),
  open: z.boolean(),
  query: z.string(),
  current: z.number().int().min(0),
  total: z.number().int().min(0),
  loading: z.boolean(),
  truncated: z.boolean(),
  /** The page lists the matches above the field. It ends when the person chooses one there. */
  listing: z.boolean().optional(),
  error: z.string().optional(),
});

/** The page open over the transcript, which the app draws the bar and the footer for; null once the chat shows again. */
export const embedPageState = z.object({
  version,
  type: z.literal('page'),
  chatId,
  page: z
    .object({
      kind: z.enum(['file', 'picture', 'agent']),
      title: z.string(),
      /** The page it was opened from, when that isn't the chat. */
      from: z.string().optional(),
      working: z.boolean(),
      stop: z.enum(['ready', 'stopping']).optional(),
    })
    .nullable(),
});

/** `back` leaves the page on top, `close` every page. */
export const embedPageCommand = z.object({
  version,
  type: z.literal('page'),
  chatId,
  action: z.enum(['back', 'close', 'stop']),
});

export const embedBarCommand = z.discriminatedUnion('type', [embedFindCommand, embedPageCommand]);
