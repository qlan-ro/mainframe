/**
 * Results an assistant shows in its conversation with the `mainframe` MCP
 * server's `result_show` tool. The transcript draws them from the call's own
 * input, which the daemon checked before it answered. The answer adds only
 * what the daemon knows: the copies it keeps of the pictures, and the folder
 * the findings' paths are in.
 */
import { z } from 'zod';
import { parseToolResultObject } from './mcp-tool-result.js';

/** The tool's name as both adapters report it in the transcript. */
export const RESULT_SHOW_TOOL = 'mcp__mainframe__result_show';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
/** The session that did the work. */
const source = { chatId: id.nullish() };

const ChangeSchema = z.object({
  ...source,
  kind: z.literal('change'),
  // A bad address costs only its button.
  prUrl: z
    .url({ protocol: /^https$/ })
    .nullish()
    .catch(null),
});

export const FindingSchema = z.object({
  severity: z.enum(['high', 'medium', 'low']),
  text: z.string(),
  path: z.string().nullish(),
  line: z.number().int().positive().nullish(),
});
export type Finding = z.infer<typeof FindingSchema>;

const FindingsSchema = z.object({
  ...source,
  kind: z.literal('findings'),
  findings: z.array(FindingSchema).min(1),
});

export const ChartPointSchema = z.object({
  label: z.string(),
  value: z.number(),
  /** The value as people read it. */
  text: z.string().nullish(),
});
export type ChartPoint = z.infer<typeof ChartPointSchema>;

const ChartSchema = z.object({
  ...source,
  kind: z.literal('chart'),
  title: z.string(),
  style: z.enum(['bars', 'line']).default('bars'),
  points: z.array(ChartPointSchema).min(1),
  table: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }).nullish(),
});

const InputSchema = z.discriminatedUnion('kind', [ChangeSchema, FindingsSchema, ChartSchema]);

/** The two pictures as attachments of `chatId`, the conversation they were first shown in. */
export const ShownPicturesSchema = z.object({ chatId: id, before: id, after: id });
export type ShownPictures = z.infer<typeof ShownPicturesSchema>;

const AnswerSchema = z.discriminatedUnion('shown', [
  z.object({ shown: z.literal('change'), pictures: ShownPicturesSchema }),
  z.object({ shown: z.literal('findings'), folder: z.string().nullable() }),
  z.object({ shown: z.literal('chart') }),
]);

export type ShownChange = z.infer<typeof ChangeSchema> & { pictures: ShownPictures };
/** `folder` is null once it is gone. */
export type ShownFindings = z.infer<typeof FindingsSchema> & { folder: string | null };
export type ShownChart = z.infer<typeof ChartSchema>;
export type ShownResult = ShownChange | ShownFindings | ShownChart;

/** What a `result_show` call shows, or null for one that failed or that this client can't draw. */
export function parseShownResult(args: unknown, answer: string): ShownResult | null {
  const input = InputSchema.safeParse(args);
  const known = parseToolResultObject(answer, AnswerSchema);
  if (!input.success || !known) return null;
  const { data } = input;
  if (data.kind === 'change') return known.shown === 'change' ? { ...data, pictures: known.pictures } : null;
  if (data.kind === 'findings') return known.shown === 'findings' ? { ...data, folder: known.folder } : null;
  return known.shown === 'chart' ? data : null;
}
