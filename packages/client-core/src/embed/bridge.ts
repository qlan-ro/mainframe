import { z } from 'zod';

export const EMBED_VERSION = 1;
const version = z.literal(EMBED_VERSION);
export const embedRequestId = z.string().min(1).max(128);

export function httpUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return url;
  } catch {
    return undefined;
  }
}

const requestId = embedRequestId;
const chatId = z.string().regex(/^[a-zA-Z0-9_-]+$/);

export const embedOpenSession = z.object({
  version,
  type: z.literal('open-session'),
  chatId,
  targetChatId: chatId,
  kind: z.enum(['fork', 'task']),
});

export const embedConfig = z.object({
  version,
  endpoint: z.string().refine((value) => {
    const url = httpUrl(value);
    return url != null && url.href === url.origin + '/';
  }),
  chatId,
  token: z.string().min(1),
  theme: z.enum(['light', 'dark']).default('light'),
  fontScale: z.number().min(0.75).max(2).default(1),
});

const image = z.object({
  name: z.string().min(1),
  mediaType: z.string().regex(/^image\/[a-zA-Z0-9.+-]+$/),
  base64: z
    .string()
    .min(1)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
const send = z.object({
  version,
  requestId,
  type: z.literal('send'),
  chatId: chatId.optional(),
  text: z.string(),
  images: z.array(image).max(5).optional(),
  steer: z.boolean().optional(),
  command: z.object({ name: z.string().min(1), source: z.string().min(1), args: z.string().optional() }).optional(),
});

export const embedQueueRows = z.array(
  z.object({
    messageId: z.string(),
    content: z.string(),
    attachmentIds: z.array(z.string()).optional(),
    pauseReason: z.string().optional(),
    heldByWork: z.boolean().optional(),
  }),
);

export const embedCommand = z
  .discriminatedUnion('type', [
    send,
    z.object({ version, requestId, type: z.literal('stop'), chatId: chatId.optional() }),
    z.object({ version, requestId, type: z.literal('edit-queued'), chatId, messageId: z.string(), text: z.string() }),
    z.object({ version, requestId, type: z.literal('remove-queued'), chatId, messageId: z.string() }),
    z.object({ version, requestId, type: z.literal('init'), config: embedConfig }),
    z.object({ version, requestId, type: z.literal('open-chat'), chatId }),
  ])
  .refine((command) => command.type !== 'send' || command.text.trim().length > 0 || Boolean(command.images?.length), {
    message: 'Send requires text or an image',
    path: ['text'],
  });

type ComposerCommand<T> = T extends { type: 'init' | 'open-chat' } ? never : Omit<T, 'version' | 'requestId'>;
export type EmbedComposerCommand = ComposerCommand<z.output<typeof embedCommand>>;

/** The longest find query the page accepts; native find fields cap their input here. */
export const FIND_QUERY_MAX_LENGTH = 1000;

export const embedFindCommand = z.object({
  version,
  type: z.literal('find'),
  chatId,
  action: z.enum(['query', 'next', 'prev', 'close']),
  query: z.string().max(FIND_QUERY_MAX_LENGTH).optional(),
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
  error: z.string().optional(),
});

export const embedMessageActions = z.object({
  version,
  type: z.literal('message-actions'),
  chatId,
  text: z.string(),
  markdown: z.string(),
  bookmark: z.object({ id: requestId, label: z.enum(['Bookmark turn', 'Remove turn bookmark']) }).optional(),
});

export type EmbedEvent = { version: typeof EMBED_VERSION } & (
  | z.output<typeof embedMessageActions>
  | z.output<typeof embedOpenSession>
  | z.output<typeof embedFindState>
  | { type: 'ready' }
  | { type: 'error'; code: 'invalid-config' }
  | { type: 'result'; requestId: string; ok: boolean; code?: 'queued_message_gone' | 'send_failed' }
  | { type: 'open-link'; url: string }
  | { type: 'quote'; chatId: string; text: string }
  | {
      type: 'chat-state';
      chatId: string;
      load: 'idle' | 'loading' | 'ready' | 'error';
      runState: 'idle' | 'running' | 'cancelling' | 'error';
      queuedCount: number;
      hasMessages: boolean;
      contextPercent?: number;
      queueRows?: z.output<typeof embedQueueRows>;
      gatePending: boolean;
      canSend: boolean;
    }
);
