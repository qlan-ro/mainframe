/**
 * `ItemMetaSchema` parsing with a per-field fallback: one wrong-typed key
 * must not drop the rest (losing `parentToolCallId` would orphan a
 * subagent's children).
 */
import { ItemMetaSchema, MAINFRAME_META_NAMESPACE, type ItemMeta } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from './accumulated-item';

const FIELD_SCHEMAS = ItemMetaSchema.shape;

function parsePerField(raw: Record<string, unknown>): ItemMeta {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(FIELD_SCHEMAS) as Array<keyof typeof FIELD_SCHEMAS>) {
    if (!(key in raw)) continue;
    const parsed = FIELD_SCHEMAS[key].safeParse(raw[key]);
    if (parsed.success) result[key] = parsed.data;
    else console.warn(`[acp] dropped invalid item-meta field "${key}"`);
  }
  return result as ItemMeta;
}

export function parseItemMeta(item: AccumulatedItem): ItemMeta {
  const raw = item.meta?.[MAINFRAME_META_NAMESPACE];
  const whole = ItemMetaSchema.safeParse(raw);
  if (whole.success) return whole.data;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  return parsePerField(raw as Record<string, unknown>);
}

export function sourceToolCallId(meta?: Record<string, unknown> | null): string | undefined {
  const raw = meta?.[MAINFRAME_META_NAMESPACE];
  if (!raw || typeof raw !== 'object' || !('sourceToolCallId' in raw)) return undefined;
  return typeof raw.sourceToolCallId === 'string' ? raw.sourceToolCallId : undefined;
}
