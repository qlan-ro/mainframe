/**
 * Field grammar of the pinned ACP v2 schema (agent-client-protocol `6cfd016aa671`, December v2 beta.7).
 * `x-deserialize-default-on-error` reads a malformed optional value as omitted (`lenient`);
 * `x-deserialize-skip-invalid-items` drops malformed items (`lenientArray`). Required fields reject.
 */
import { z } from 'zod';

/** A wire string that may also carry a future ACP value or a `_`-prefixed extension. */
export type OpenString<Known extends string> = Known | (string & {});

export function openString<const Known extends readonly string[]>(_known: Known): z.ZodType<OpenString<Known[number]>> {
  return z.custom<OpenString<Known[number]>>((value) => typeof value === 'string');
}

/** A nullable patch field: omitted keeps, `null` clears, a value replaces, a malformed value reads as omitted. */
export function lenient<T extends z.ZodType>(schema: T) {
  return schema.nullish().catch(undefined);
}

export function lenientArray<T extends z.ZodType>(item: T) {
  return z.array(z.unknown()).transform((values) =>
    values.flatMap((value) => {
      const parsed = item.safeParse(value);
      return parsed.success ? [parsed.data as z.output<T>] : [];
    }),
  );
}

/** `_meta`: a patch by top-level key on upserts, scoped to the frame on chunks and snapshots. */
export const MetaSchema = lenient(z.record(z.string(), z.unknown()));
export type Meta = Record<string, unknown>;

/** Schema `Error`, as an `error` stop reason carries it. */
export const AcpErrorSchema = z
  .object({
    code: z.number().int(),
    message: z.string(),
    data: z.unknown().optional(),
  })
  .loose();
export type AcpError = z.infer<typeof AcpErrorSchema>;
