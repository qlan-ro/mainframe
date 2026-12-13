/**
 * ACP content blocks and streamed chunks. `ContentBlockSchema` holds the five standard types.
 * A future or `_`-prefixed block type is valid on the wire; readers skip it in arrays and
 * read a chunk carrying one as `content: null` (nothing to append), as the schema allows.
 */
import { z } from 'zod';
import { lenient, lenientArray, MetaSchema, openString } from './open-values.js';

export type MessageId = string;

export const AnnotationsSchema = z
  .object({
    audience: lenient(lenientArray(openString(['assistant', 'user'] as const))),
    lastModified: lenient(z.string()),
    priority: lenient(z.number().min(0).max(1)),
    _meta: MetaSchema,
  })
  .loose();
export type Annotations = z.infer<typeof AnnotationsSchema>;

const annotated = { annotations: lenient(AnnotationsSchema), _meta: MetaSchema };

export const TextContentBlockSchema = z.object({ type: z.literal('text'), text: z.string(), ...annotated }).loose();
export type TextContentBlock = z.infer<typeof TextContentBlockSchema>;

export const ImageContentBlockSchema = z
  .object({ type: z.literal('image'), data: z.string(), mimeType: z.string(), uri: lenient(z.string()), ...annotated })
  .loose();
export type ImageContentBlock = z.infer<typeof ImageContentBlockSchema>;

export const AudioContentBlockSchema = z
  .object({ type: z.literal('audio'), data: z.string(), mimeType: z.string(), ...annotated })
  .loose();
export type AudioContentBlock = z.infer<typeof AudioContentBlockSchema>;

export const IconSchema = z
  .object({
    src: z.string(),
    mimeType: lenient(z.string()),
    sizes: lenient(lenientArray(z.string())),
    theme: lenient(openString(['light', 'dark'] as const)),
    _meta: MetaSchema,
  })
  .loose();
export type Icon = z.infer<typeof IconSchema>;

export const ResourceLinkContentBlockSchema = z
  .object({
    type: z.literal('resource_link'),
    name: z.string(),
    uri: z.string(),
    title: lenient(z.string()),
    description: lenient(z.string()),
    icons: lenient(lenientArray(IconSchema)),
    mimeType: lenient(z.string()),
    size: lenient(z.number().int().nonnegative()),
    ...annotated,
  })
  .loose();
export type ResourceLinkContentBlock = z.infer<typeof ResourceLinkContentBlockSchema>;

const resourceShared = { uri: z.string(), mimeType: lenient(z.string()), _meta: MetaSchema };

export const EmbeddedResourceContentsSchema = z.union([
  z.object({ text: z.string(), ...resourceShared }).loose(),
  z.object({ blob: z.string(), ...resourceShared }).loose(),
]);
export type EmbeddedResourceContents = z.infer<typeof EmbeddedResourceContentsSchema>;

export const EmbeddedResourceContentBlockSchema = z
  .object({ type: z.literal('resource'), resource: EmbeddedResourceContentsSchema, ...annotated })
  .loose();
export type EmbeddedResourceContentBlock = z.infer<typeof EmbeddedResourceContentBlockSchema>;

export const ContentBlockSchema = z.discriminatedUnion('type', [
  TextContentBlockSchema,
  ImageContentBlockSchema,
  AudioContentBlockSchema,
  ResourceLinkContentBlockSchema,
  EmbeddedResourceContentBlockSchema,
]);
export type ContentBlock = z.infer<typeof ContentBlockSchema>;

export const CONTENT_BLOCK_TYPES = ['text', 'image', 'audio', 'resource_link', 'resource'] as const;

/** A known block type must be well formed; any other `type` string is an unrecognised block read as `null`. */
export function recognisedOrNull<T extends z.ZodType>(schema: T, knownTypes: readonly string[]) {
  const unrecognised = z
    .object({ type: z.string().refine((type) => !knownTypes.includes(type)) })
    .loose()
    .transform(() => null);
  return z.union([schema, unrecognised]);
}

export const ContentBlockOrUnrecognisedSchema = recognisedOrNull(ContentBlockSchema, CONTENT_BLOCK_TYPES);

/** Replacement content: malformed and unrecognised blocks are skipped. */
export const ContentListSchema = lenient(lenientArray(ContentBlockSchema));

/** One streamed item of message content. Its `_meta` belongs to the chunk and never patches the message. */
export const ContentChunkSchema = z
  .object({
    messageId: z.string(),
    content: ContentBlockOrUnrecognisedSchema,
    _meta: MetaSchema,
  })
  .loose();
export type ContentChunk = z.infer<typeof ContentChunkSchema>;
