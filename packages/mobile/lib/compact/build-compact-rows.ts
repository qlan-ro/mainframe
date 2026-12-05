import type { CompactRow, CompactToolPart, CompactToolRow, KeyedPart, ToolKind, ToolStatus } from './types';
import { isFullCard, mergeableKinds, toolKind } from './tool-kind';
import { resolveToolStatus } from './tool-status';
import { toolRowData } from './row-data';
import { toolLabel, toolTarget } from './tool-label';

type KeyedTool = { key: string; part: CompactToolPart };

function toolRow(parts: KeyedTool[], kind: ToolKind, status: ToolStatus): CompactToolRow {
  const tools = parts.map(({ part }) => part);
  return {
    type: 'tool',
    keys: parts.map(({ key }) => key),
    toolCallIds: tools.map((part) => part.toolCallId),
    kind,
    status,
    label: toolLabel(tools, kind, status),
    ...toolRowData(tools, kind, status),
  };
}

function appendNonTool(rows: CompactRow[], { key, part }: KeyedPart): void {
  if (part.type !== 'reasoning') {
    rows.push({ type: 'passthrough', keys: [key] });
    return;
  }
  const last = rows[rows.length - 1];
  if (last?.type === 'reasoning') {
    last.keys.push(key);
    last.running ||= part.running;
    last.label = last.running ? 'Thinking' : 'Thought';
  } else
    rows.push({ type: 'reasoning', keys: [key], running: part.running, label: part.running ? 'Thinking' : 'Thought' });
}

/**
 * One row per step. Adjacent successful calls of one mergeable kind merge when a specific summary stays
 * meaningful; prose, images, reasoning, full cards, another kind or any call that is not a plain success
 * end a run. Blank text does not.
 */
export function buildCompactRows(parts: readonly KeyedPart[], pendingToolIds: ReadonlySet<string>): CompactRow[] {
  const rows: CompactRow[] = [];
  let run: KeyedTool[] = [];
  let runKind: ToolKind = 'unknown';
  const flush = () => {
    if (run.length) rows.push(toolRow(run, runKind, 'success'));
    run = [];
  };
  for (const { key, part } of parts) {
    if (part.type === 'text' && !part.text.trim()) continue;
    if (part.type !== 'tool-call' || isFullCard(part.toolName)) {
      flush();
      appendNonTool(rows, { key, part });
      continue;
    }
    const kind = toolKind(part.toolName);
    const status = resolveToolStatus(part, pendingToolIds);
    const eligible = status === 'success' && mergeableKinds.has(kind) && toolTarget([part], kind) !== undefined;
    if (!eligible) {
      flush();
      rows.push(toolRow([{ key, part }], kind, status));
      continue;
    }
    if (runKind !== kind || toolTarget([...run.map((entry) => entry.part), part], kind) === undefined) flush();
    runKind = kind;
    run.push({ key, part });
  }
  flush();
  return rows;
}
