/**
 * The object a `mainframe` MCP tool returned, read from the result text a
 * transcript keeps. Claude keeps the object as the text; Codex keeps the MCP
 * content array encoded as JSON, with the object inside its text block. Only
 * call this on the result of the named tool: text the model wrote is never one.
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

function textBlock(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { type, text } = value as Record<string, unknown>;
  return type === 'text' && typeof text === 'string' ? text : undefined;
}

export function parseToolResultObject<T>(text: string, schema: z.ZodType<T>): T | null {
  const value = parseJson(text.trim());
  const candidates = Array.isArray(value)
    ? value.map(textBlock).flatMap((t) => (t === undefined ? [] : [parseJson(t)]))
    : [value];
  for (const candidate of candidates) {
    const parsed = schema.safeParse(candidate);
    if (parsed.success) return parsed.data;
  }
  return null;
}
