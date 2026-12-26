import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { StepNode } from './run-timeline';

function decode(raw?: string): unknown {
  if (!raw) return;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function itemName(item: unknown): string | undefined {
  if (object(item)) {
    const name = item.title ?? item.name;
    if (typeof name === 'string') return typeof item.number === 'number' ? `#${item.number} ${name}` : name;
  }
  if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') return String(item);
}

export function repeatItems(raw: string | undefined, output: string, field?: string) {
  const result = decode(raw);
  if (!object(result)) return;
  const value = result[output];
  const items = field && object(value) ? value[field] : value;
  return Array.isArray(items) ? items : undefined;
}

export function resultLines({ entry, step }: StepNode): string[] {
  const raw = entry.outputPreview;
  if (!raw) return [];
  const value = decode(raw);
  if (!object(value)) return [raw];
  const entries = Object.entries(value);
  if (entry.kind === 'ask_agent' && typeof value.result === 'string') {
    const extra = entries.filter(([key]) => key !== 'chatId' && key !== 'result');
    return [value.result, ...extra.map(([key, v]) => key + ': ' + JSON.stringify(v))];
  }
  if (step?.kind === 'ask_me') {
    return entries.map(([key, v]) => {
      const name = step.fields.find((f) => f.key === key)?.label || key;
      return `${name}: ${Array.isArray(v) ? v.join(', ') : (itemName(v) ?? JSON.stringify(v))}`;
    });
  }
  const list = entries[0]?.[1];
  if (entries.length === 1 && Array.isArray(list)) {
    if (!list.length) return ['No items'];
    return list.map((item) => itemName(item) ?? JSON.stringify(item));
  }
  return [raw];
}

export function RunResult({ lines, testId }: { lines: string[]; testId: string }) {
  const [all, setAll] = useState(false);
  const long = lines.length > 8 || lines.some((line) => line.length > 800);
  const shown = all ? lines : lines.slice(0, 8);
  return (
    <div
      data-testid={testId}
      className="my-1 rounded-md bg-muted/50 px-3 py-2 text-body whitespace-pre-wrap wrap-anywhere"
    >
      <ul>
        {shown.map((line, i) => (
          <li key={i}>{!all && line.length > 800 ? line.slice(0, 800) + '…' : line}</li>
        ))}
      </ul>
      {long && (
        <Button
          variant="ghost"
          size="xs"
          data-testid={`${testId}-more`}
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? 'Show less' : 'Show all'}
        </Button>
      )}
    </div>
  );
}
