/**
 * Inline HTML previews an agent publishes with the `mainframe` MCP server's
 * `html_render` tool (todo #437). The tool's result is a small reference; the
 * document itself is fetched through the authenticated chat API
 * (`GET /api/chats/:chatId/html-previews/:previewId?toolCallId=…`, naming the
 * call whose row shows it: the daemon binds each preview to the chat and the
 * provider tool call that published it) and rendered by the client in its own
 * sandbox. A client that does not know the tool shows the ordinary tool row.
 * The call's own input reaches clients without the document: the daemon
 * replaces `html` with `htmlBytes` (its size), live and on replay.
 */
import { z } from 'zod';

/** The tool's name as both adapters report it in the transcript. */
export const HTML_RENDER_TOOL = 'mcp__mainframe__html_render';

/** Largest document one preview may hold, in UTF-8 bytes. */
export const MAX_HTML_PREVIEW_BYTES = 256 * 1024;
/** Most HTML bytes one chat may hold across its previews. */
export const MAX_HTML_PREVIEW_BYTES_PER_CHAT = 4 * 1024 * 1024;
/**
 * Longest preview title, in characters (Unicode code points, as the daemon
 * counts them, not UTF-16 units: an emoji is one).
 */
export const MAX_HTML_PREVIEW_TITLE_CHARS = 120;

/** What `html_render` returns, and all a transcript keeps of the preview. */
export const HtmlPreviewRefSchema = z.object({
  previewId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  title: z
    .string()
    .refine((title) => [...title].length <= MAX_HTML_PREVIEW_TITLE_CHARS)
    .nullish(),
  bytes: z.number().int().nonnegative(),
});
export type HtmlPreviewRef = z.infer<typeof HtmlPreviewRefSchema>;

/** One stored preview, as the chat API returns it. */
export interface HtmlPreview {
  id: string;
  chatId: string;
  /** The provider's id for the `html_render` call that published it. */
  toolCallId: string;
  title: string | null;
  html: string;
  bytes: number;
  createdAt: string;
}

/** Whether HTML files render in chats by themselves, and the document the chat's agent is writing now: a file, or with
 * no path one it will publish. */
export const HtmlPreviewStatusSchema = z.object({
  enabled: z.boolean(),
  live: z.object({ toolCallId: z.string(), path: z.string().nullable() }).nullable(),
});
export type HtmlPreviewStatus = z.infer<typeof HtmlPreviewStatusSchema>;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    /* expected: a failed call's text is prose, not a reference */
    return undefined;
  }
}

function textBlock(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { type, text } = value as Record<string, unknown>;
  return type === 'text' && typeof text === 'string' ? text : undefined;
}

/**
 * The reference in an `html_render` tool result's text. Claude keeps the
 * reference object as the text; Codex keeps the MCP content array encoded as
 * JSON, with the reference inside its text block. Anything else is not a
 * reference. Only call this on the result of an `html_render` call: text the
 * model wrote is never a reference.
 */
export function parseHtmlPreviewRef(text: string): HtmlPreviewRef | null {
  const value = parseJson(text.trim());
  const candidates = Array.isArray(value)
    ? value.map(textBlock).flatMap((t) => (t === undefined ? [] : [parseJson(t)]))
    : [value];
  for (const candidate of candidates) {
    const parsed = HtmlPreviewRefSchema.safeParse(candidate);
    if (parsed.success) return parsed.data;
  }
  return null;
}
