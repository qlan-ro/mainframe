import { z } from 'zod';
import { SessionConfigOptionsSchema } from '@qlan-ro/mainframe-types';
import { SHOW_RUNNING_STEPS_DEFAULT } from '../transcript/running-steps';
import { embedEarlierSends, embedSendKey, embedUnsettledSend, type EmbedUnsettledSend } from './unsettled-send';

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
  kind: z.enum(['fork', 'task', 'consult']),
});

export const embedConfig = z.object({
  version,
  endpoint: z.string().refine((value) => {
    const url = httpUrl(value);
    return url != null && url.href === url.origin + '/';
  }),
  chatId,
  token: z.string().min(1),
  /** The worker's name, shown where a card says who runs something. */
  label: z.string().min(1).default('Paired worker'),
  theme: z.enum(['light', 'dark']).default('light'),
  fontScale: z.number().min(0.75).max(2).default(1),
  showRunningSteps: z.boolean().default(SHOW_RUNNING_STEPS_DEFAULT),
  showMentionedFiles: z.boolean().default(false),
});

/** The chat a shared bot's events name. Its own ids belong to another worker. */
export const EMBED_BOT_CHAT = 'shared-bot';

/** A shared bot's conversation, in the rows the host read through Cloud. */
export const embedBotChat = z.object({
  id: z.string().min(1),
  name: z.string(),
  running: z.boolean(),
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
export const embedBotDisplay = embedConfig.pick({ theme: true, fontScale: true, showRunningSteps: true });

/** The host's viewer preferences, applied to the open page without reloading it. */
export const embedPreferences = z.object({ showRunningSteps: z.boolean(), showMentionedFiles: z.boolean() });

const image = z.object({
  name: z.string().min(1),
  mediaType: z.string().regex(/^image\/[a-zA-Z0-9.+-]+$/),
  base64: z
    .string()
    .min(1)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
/** Every unsettled send of a chat, open or left behind another. One it no longer lists is settled. */
export const embedSends = z.object({
  version,
  type: z.literal('sends'),
  chatId,
  sends: z.array(embedUnsettledSend),
});

const send = z.object({
  version,
  requestId,
  type: z.literal('send'),
  key: embedSendKey,
  chatId: chatId.optional(),
  text: z.string(),
  images: z.array(image).max(5).optional(),
  steer: z.boolean().optional(),
});

export const embedQueueRows = z.array(
  z.object({
    messageId: z.string(),
    content: z.string(),
    attachmentIds: z.array(z.string()).optional(),
    pauseReason: z.string().optional(),
    heldByWork: z.boolean().optional(),
    delivery: z.string().optional(),
  }),
);

/** What this window holds for the chat: not with the agent until it is sent again, unless `unconfirmed` says it may be. */
export const embedHeldRows = z.array(
  z.object({
    messageId: z.string(),
    content: z.string(),
    attachmentIds: z.array(z.string()).optional(),
    unconfirmed: z.boolean().optional(),
  }),
);

export const embedCommand = z
  .discriminatedUnion('type', [
    send,
    z.object({ version, requestId, type: z.literal('stop'), chatId: chatId.optional() }),
    z.object({ version, requestId, type: z.literal('edit-queued'), chatId, messageId: z.string(), text: z.string() }),
    z.object({ version, requestId, type: z.literal('remove-queued'), chatId, messageId: z.string() }),
    z.object({ version, requestId, type: z.literal('send-held'), chatId, rows: embedHeldRows.min(1) }),
    z.object({ version, requestId, type: z.literal('init'), config: embedConfig, sends: embedEarlierSends }),
    z.object({ version, requestId, type: z.literal('open-chat'), chatId, sends: embedEarlierSends }),
    z.object({
      version,
      requestId,
      type: z.literal('show-bot-chat'),
      chat: embedBotChat,
      display: embedBotDisplay,
    }),
    z.object({
      version,
      requestId,
      type: z.literal('project-rules'),
      id: requestId,
      rules: z
        .object({ projectInstructions: z.string().optional(), projectKnowledge: z.array(z.string()).optional() })
        .optional(),
      error: z.string().optional(),
    }),
    embedPreferences.extend({ version, requestId, type: z.literal('preferences') }),
  ])
  .refine((command) => command.type !== 'send' || command.text.trim().length > 0 || Boolean(command.images?.length), {
    message: 'Send requires text or an image',
    path: ['text'],
  });

/** `held_changed`: the held rows a Send was bound to changed before it could claim them; nothing was sent. */
export type EmbedResultCode = 'queued_message_gone' | 'send_failed' | 'held_changed';

type ComposerCommand<T> = T extends {
  type: 'init' | 'open-chat' | 'show-bot-chat' | 'preferences' | 'project-rules';
}
  ? never
  : Omit<T, 'version' | 'requestId'>;
export type EmbedComposerCommand = ComposerCommand<z.output<typeof embedCommand>>;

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
  error: z.string().optional(),
});

export const embedMessageActions = z.object({
  version,
  type: z.literal('message-actions'),
  action: z.enum(['copy', 'read']).optional(),
  chatId,
  text: z.string(),
  markdown: z.string(),
  bookmark: z.object({ id: requestId, label: z.enum(['Bookmark turn', 'Remove turn bookmark']) }).optional(),
});

/** A held link: `title` is its address or path. The phone copies what an item says to, and hands the others back by index. */
export const embedLinkActions = z.object({
  version,
  type: z.literal('link-actions'),
  chatId,
  id: requestId,
  title: z.string(),
  items: z.array(z.object({ label: z.string().min(1), copy: z.string().optional() })).min(1),
});

/**
 * The open chat's slash commands on its adapter's connection in the page, each list as it arrives;
 * null once the session leaves that connection. `[]` means the session lists none.
 */
export const embedSessionCommands = z.object({
  version,
  type: z.literal('commands'),
  chatId,
  commands: z
    .array(
      z.object({
        name: z.string().min(1),
        description: z.string(),
        hint: z.string().optional(),
        origin: z
          .object({
            source: z.string(),
            adapterId: z.string().nullish(),
            displayName: z.string().nullish(),
            scope: z.string().nullish(),
          })
          .optional(),
      }),
    )
    .max(2000)
    .nullable(),
});

/**
 * The open chat's session settings on its adapter's connection in the page, each list as it
 * arrives; null once the session leaves that connection.
 */
export const embedSessionConfig = z.object({
  version,
  type: z.literal('config'),
  chatId,
  adapterId: z.string().nullable(),
  configOptions: SessionConfigOptionsSchema.nullable(),
});

/** The page isn't signed in to Cloud, so it asks the phone what a shared project's turns follow. */
export const embedRulesRequest = z.object({
  version,
  type: z.literal('project-rules'),
  id: requestId,
  projectId: z.string().min(1),
});

/** Take back on a message the agent has not read: the phone removes it from the queue and puts it in its message box. */
export const embedTakeBack = z.object({
  version,
  type: z.literal('take-back'),
  chatId,
  messageId: z.string().min(1),
  content: z.string(),
  attachmentIds: z.array(z.string()).optional(),
});

export type EmbedEvent = { version: typeof EMBED_VERSION } & (
  | z.output<typeof embedSessionCommands>
  | z.output<typeof embedSessionConfig>
  | z.output<typeof embedMessageActions>
  | z.output<typeof embedLinkActions>
  | z.output<typeof embedOpenSession>
  | z.output<typeof embedRulesRequest>
  | z.output<typeof embedFindState>
  | z.output<typeof embedSends>
  | z.output<typeof embedTakeBack>
  | { type: 'ready' }
  | { type: 'error'; code: 'invalid-config' }
  | {
      type: 'result';
      requestId: string;
      ok: boolean;
      code?: EmbedResultCode;
      /** A send's message, while it is not settled: the phone keeps its own copy until `sends` stops listing it. */
      unsettled?: EmbedUnsettledSend;
    }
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
      heldRows?: z.output<typeof embedHeldRows>;
      gatePending: boolean;
      canSend: boolean;
    }
);
