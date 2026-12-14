/**
 * Tool calls: the `ToolCallUpdate` upsert and its streamed-append sibling `ToolCallContentChunk`.
 * Every field but `toolCallId` patches: omitted keeps, `null` clears, a value replaces; arrays
 * replace whole, and `_meta` patches by top-level key. Unknown kinds display as `other`, and an
 * unrecognised status means the call is still in progress.
 */
import { z } from 'zod';
import { ContentBlockSchema, recognisedOrNull } from './content.js';
import { lenient, lenientArray, MetaSchema, openString, type OpenString } from './open-values.js';

export type ToolCallId = string;

export const TOOL_KINDS = [
  'read',
  'edit',
  'delete',
  'move',
  'search',
  'execute',
  'think',
  'fetch',
  'switch_mode',
  'other',
] as const;
export const ToolKindSchema = openString(TOOL_KINDS);
export type ToolKind = OpenString<(typeof TOOL_KINDS)[number]>;

export const TOOL_CALL_STATUSES = ['pending', 'in_progress', 'paused', 'completed', 'failed', 'cancelled'] as const;
export const ToolCallStatusSchema = openString(TOOL_CALL_STATUSES);
export type ToolCallStatus = OpenString<(typeof TOOL_CALL_STATUSES)[number]>;

export const ToolCallLocationSchema = z
  .object({
    path: z.string(),
    line: lenient(z.number().int().min(1)),
    _meta: MetaSchema,
  })
  .loose();
export type ToolCallLocation = z.infer<typeof ToolCallLocationSchema>;

export const DiffFileTypeSchema = openString(['text', 'binary', 'directory', 'symlink'] as const);
export type DiffFileType = z.infer<typeof DiffFileTypeSchema>;

export const DiffPatchSchema = z
  .object({
    format: openString(['git_patch'] as const),
    text: z.string(),
    _meta: MetaSchema,
  })
  .loose();
export type DiffPatch = z.infer<typeof DiffPatchSchema>;

const diffChangeShared = {
  fileType: lenient(DiffFileTypeSchema),
  mimeType: lenient(z.string()),
  _meta: MetaSchema,
};

/** `add`/`delete`/`modify` carry `path`, `move`/`copy` carry `oldPath` + `path`. A future operation is skipped. */
export const DiffChangeSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('add'), path: z.string(), ...diffChangeShared }).loose(),
  z.object({ operation: z.literal('delete'), path: z.string(), ...diffChangeShared }).loose(),
  z.object({ operation: z.literal('modify'), path: z.string(), ...diffChangeShared }).loose(),
  z.object({ operation: z.literal('move'), oldPath: z.string(), path: z.string(), ...diffChangeShared }).loose(),
  z.object({ operation: z.literal('copy'), oldPath: z.string(), path: z.string(), ...diffChangeShared }).loose(),
]);
export type DiffChange = z.infer<typeof DiffChangeSchema>;

export const DiffSchema = z
  .object({
    changes: lenientArray(DiffChangeSchema),
    patch: lenient(DiffPatchSchema),
    _meta: MetaSchema,
  })
  .loose();
export type Diff = z.infer<typeof DiffSchema>;

export const ToolCallContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('content'), content: ContentBlockSchema, _meta: MetaSchema }).loose(),
  z.object({ type: z.literal('diff'), ...DiffSchema.shape }).loose(),
  z.object({ type: z.literal('terminal'), terminalId: z.string(), _meta: MetaSchema }).loose(),
  z.object({ type: z.literal('session'), sessionId: z.string(), _meta: MetaSchema }).loose(),
]);
export type ToolCallContent = z.infer<typeof ToolCallContentSchema>;

export const TOOL_CALL_CONTENT_TYPES = ['content', 'diff', 'terminal', 'session'] as const;

/** Controls the Client may use on this call; an object (even `{}`) under `cancel` permits `tool_call/cancel`. */
export const ToolCallCapabilitiesSchema = z
  .object({
    cancel: lenient(z.object({ _meta: MetaSchema }).loose()),
    _meta: MetaSchema,
  })
  .loose();
export type ToolCallCapabilities = z.infer<typeof ToolCallCapabilitiesSchema>;

export const ToolCallUpdateSchema = z
  .object({
    toolCallId: z.string(),
    name: lenient(z.string()),
    title: lenient(z.string()),
    kind: lenient(ToolKindSchema),
    status: lenient(ToolCallStatusSchema),
    content: lenient(lenientArray(ToolCallContentSchema)),
    locations: lenient(lenientArray(ToolCallLocationSchema)),
    rawInput: z.unknown().optional(),
    rawOutput: z.unknown().optional(),
    capabilities: lenient(ToolCallCapabilitiesSchema),
    _meta: MetaSchema,
  })
  .loose();
export type ToolCallUpdate = z.infer<typeof ToolCallUpdateSchema>;

/** One appended content item. An unrecognised content type reads as `null`: nothing to append. */
export const ToolCallContentChunkSchema = z
  .object({
    toolCallId: z.string(),
    content: recognisedOrNull(ToolCallContentSchema, TOOL_CALL_CONTENT_TYPES),
    _meta: MetaSchema,
  })
  .loose();
export type ToolCallContentChunk = z.infer<typeof ToolCallContentChunkSchema>;
