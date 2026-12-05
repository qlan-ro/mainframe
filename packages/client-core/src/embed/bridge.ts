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

export const embedCommand = z.discriminatedUnion('type', [
  z.object({ version, requestId, type: z.literal('send'), text: z.string().refine((text) => text.trim() !== '') }),
  z.object({ version, requestId, type: z.literal('stop') }),
  z.object({ version, requestId, type: z.literal('init'), config: embedConfig }),
  z.object({ version, requestId, type: z.literal('open-chat'), chatId }),
]);

export type EmbedEvent = { version: typeof EMBED_VERSION } & (
  | { type: 'ready' }
  | { type: 'error'; code: 'invalid-config' }
  | { type: 'result'; requestId: string; ok: boolean }
  | { type: 'open-link'; url: string }
  | {
      type: 'chat-state';
      chatId: string;
      load: 'idle' | 'loading' | 'ready' | 'error';
      runState: 'idle' | 'running' | 'cancelling' | 'error';
      queuedCount: number;
      gatePending: boolean;
      canSend: boolean;
    }
);
