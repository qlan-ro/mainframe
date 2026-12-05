/**
 * Item fixtures for the projection suites. Not a `*.test.ts`, so vitest's
 * include glob never collects it as a suite.
 */
import type { ItemMeta } from '@qlan-ro/mainframe-types';
import type { AccumulatedMessageItem, AccumulatedThoughtItem, AccumulatedToolCallItem } from '../item-accumulator';

export const FIRST_SEEN = '2026-09-01T00:00:00.000Z';

export function meta(fields: ItemMeta & Record<string, unknown>): Record<string, unknown> {
  return { '_mainframe.dev': fields };
}

export function message(
  id: string,
  text: string,
  fields: ItemMeta & Record<string, unknown> = {},
  role: 'user' | 'agent' = 'agent',
): AccumulatedMessageItem {
  return { kind: 'message', origin: 'live', id, role, content: [{ type: 'text', text }], meta: meta(fields) };
}

export function thought(
  id: string,
  text: string,
  fields: ItemMeta & Record<string, unknown> = {},
): AccumulatedThoughtItem {
  return { kind: 'thought', origin: 'live', id, content: [{ type: 'text', text }], meta: meta(fields) };
}

export function toolCall(
  id: string,
  overrides: Partial<AccumulatedToolCallItem> = {},
  fields: ItemMeta & Record<string, unknown> = {},
): AccumulatedToolCallItem {
  return {
    kind: 'tool-call',
    origin: 'live',
    id,
    title: 'Bash',
    status: 'completed',
    content: [],
    rawInput: { command: 'ls' },
    meta: meta(fields),
    ...overrides,
  };
}

export function textResult(text: string, blockMeta?: Record<string, unknown>) {
  return {
    type: 'content' as const,
    content: { type: 'text' as const, text, ...(blockMeta ? { _meta: blockMeta } : {}) },
  };
}
