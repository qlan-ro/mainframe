/** What a step gave back, in words. */
import { formatBytes } from '@/features/viewers/viewer-status';
import type { AutomationRunSummary, AutomationStep, AutomationTimelineEntry } from '../contract';
import { innerSteps } from '../editor/confirm-step-loss';
import type { StepNode } from './run-timeline';

/** The daemon sends this in place of an output over 32 KB. */
const CUT = /^\[truncated — (\d+) bytes\]$/;

export interface StepResult {
  /** The name of a list. */
  title?: string;
  lines: string[];
  /** The output as recorded, only when the lines leave something out. */
  raw?: string;
  /** The daemon left the output out, so the line only says how long it is. */
  cut?: boolean;
}

/** The recorded lists too long for the timeline that a repeat goes through. */
export function cutLists(steps: AutomationStep[], timeline: AutomationTimelineEntry[]): string[] {
  const sources = new Set(
    steps.flatMap(function sourcesOf(step): string[] {
      const inner = innerSteps(step).flatMap(sourcesOf);
      return step.kind === 'repeat' ? [step.items.stepId, ...inner] : inner;
    }),
  );
  return timeline
    .filter(({ stepId, outputPreview }) => sources.has(stepId) && CUT.test(outputPreview ?? ''))
    .map(({ stepRef }) => stepRef);
}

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

/** What the last agent of a finished run wrote, when that is a text. */
export function reportOf(
  run: AutomationRunSummary,
  timeline: AutomationTimelineEntry[],
): { stepId: string; text: string } | undefined {
  if (run.status !== 'succeeded') return;
  const agent = timeline.filter((entry) => entry.kind === 'ask_agent' && entry.stepRef === entry.stepId).pop();
  const output = decode(agent?.outputPreview);
  const text = object(output) && typeof output.result === 'string' ? output.result.trim() : '';
  return agent && text ? { stepId: agent.stepId, text } : undefined;
}

const isScalar = (value: unknown) => ['string', 'number', 'boolean'].includes(typeof value);

export function itemName(item: unknown): string | undefined {
  if (object(item)) {
    const name = item.title ?? item.name;
    if (typeof name === 'string') return typeof item.number === 'number' ? `#${item.number} ${name}` : name;
  }
  if (isScalar(item)) return String(item);
}

export function repeatItems(raw: string | undefined, output: string, field?: string) {
  const result = decode(raw);
  if (!object(result)) return;
  const value = result[output];
  const items = field && object(value) ? value[field] : value;
  return Array.isArray(items) ? items : undefined;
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
    if (key === 'exitCode') return [`Exit code ${inWords(value)}`];
    const main = entries.length === 1 || MAIN.has(key);
    if (main && Array.isArray(value)) return listLines(value);
    if (main) return value === '' ? [] : [inWords(value)];
    return [`${nameOf(key)}: ${inWords(value)}`];
  });
}

export function readResult({ entry, step }: StepNode): StepResult {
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
