/**
 * The object a `mainframe` MCP tool returned, read from the result text a
 * transcript keeps. Only call this on the result of the named tool: text the
 * model wrote is never one.
 */
import type { z } from 'zod';

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    /* expected: a failed call's text is prose, not an object */
    return undefined;
  }
}

export function parseToolResultObject<T>(text: string, schema: z.ZodType<T>): T | null {
  const parsed = schema.safeParse(parseJson(text.trim()));
  return parsed.success ? parsed.data : null;
}
