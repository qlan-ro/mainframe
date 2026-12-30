/** What an automation's step gave back, in words. */
import type { AutomationStep, AutomationTimelineEntry } from '@qlan-ro/mainframe-types';
import { formatBytes } from '../format-bytes';

/** The daemon sends this in place of an output over 32 KB. */
export const CUT = /^\[truncated — (\d+) bytes\]$/;

export interface StepResult {
  /** The name of a list. */
  title?: string;
  lines: string[];
  /** The output as recorded, only when the lines leave something out. */
  raw?: string;
  /** The daemon left the output out, so the line only says how long it is. */
  cut?: boolean;
}

export function decode(raw?: string): unknown {
  if (!raw) return;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const isScalar = (value: unknown) => ['string', 'number', 'boolean'].includes(typeof value);

export function itemName(item: unknown): string | undefined {
  if (object(item)) {
    const name = item.title ?? item.name;
    if (typeof name === 'string') return typeof item.number === 'number' ? `#${item.number} ${name}` : name;
  }
  if (isScalar(item)) return String(item);
}

const inWords = (value: unknown): string =>
  Array.isArray(value) ? value.map(inWords).join(', ') : (itemName(value) ?? JSON.stringify(value));

function listLines(list: unknown[]): string[] {
  return list.length > 0 ? list.map(inWords) : ['No items'];
}

/** `exitCode` as "Exit code". */
const nameOf = (key: string) =>
  key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`)
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/\b(pr|id|url)(s?)\b/gi, (_, word: string, s: string) => word.toUpperCase() + s);

/** The outputs that need no name. */
const MAIN = new Set(['output', 'result']);

/** The text or list a step is for stands on its own; anything beside it gets its name. */
function outputLines(entries: [string, unknown][]): string[] {
  return entries.flatMap(([key, value]) => {
    if (key === 'prNumber' && typeof value === 'number') return [`#${value}`];
    if (key === 'exitCode') return [`Exit code ${inWords(value)}`];
    const main = entries.length === 1 || MAIN.has(key);
    if (main && Array.isArray(value)) return listLines(value);
    if (main) return value === '' ? [] : [inWords(value)];
    return [`${nameOf(key)}: ${inWords(value)}`];
  });
}

export interface RecordedStep {
  entry: AutomationTimelineEntry;
  /** Null when the step was deleted since the run. */
  step: AutomationStep | null;
}

export function readResult({ entry, step }: RecordedStep): StepResult {
  const raw = entry.outputPreview;
  if (!raw) return { lines: [] };
  const size = CUT.exec(raw)?.[1];
  if (size) return { lines: [`This result is ${formatBytes(Number(size))}.`], cut: true };
  const value = decode(raw);
  if (Array.isArray(value)) return { lines: listLines(value), raw };
  if (!object(value)) return { lines: [isScalar(value) ? String(value) : raw] };
  const entries = Object.entries(value).filter(([key]) => key !== 'chatId');
  if (step?.kind === 'ask_me') {
    const label = (key: string) => step.fields.find((f) => f.key === key)?.label || key;
    return { lines: entries.map(([key, answer]) => `${label(key)}: ${inWords(answer)}`) };
  }
  const [only, ...rest] = entries;
  const title = only && !rest.length && Array.isArray(only[1]) && !MAIN.has(only[0]) ? nameOf(only[0]) : undefined;
  return { title, lines: outputLines(entries), raw: entries.every(([, v]) => isScalar(v)) ? undefined : raw };
}

/** `null` while the entry has no closed start/end (still running or waiting). */
export function formatDuration(startedAt?: number, finishedAt?: number): string | null {
  if (startedAt == null || finishedAt == null) return null;
  const ms = Math.max(0, finishedAt - startedAt);
  if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total}s`;
  const seconds = total % 60;
  return `${Math.floor(total / 60)}m${seconds ? ` ${seconds}s` : ''}`;
}

/** A result in one line, for a row that is closed. */
export const previewLine = ({ kind }: AutomationTimelineEntry, lines: string[]): string | undefined =>
  kind === 'ask_me' ? lines.join(' · ') : lines[0]?.split('\n')[0]?.replace(/^#+ /, '');
