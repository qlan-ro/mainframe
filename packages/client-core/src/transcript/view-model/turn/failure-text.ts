/**
 * What a finished turn's record says of its failures (`WorkHeader`), as shadcn Trace's Whole Turn does: "1 command
 * failed", "2 edits failed", "3 steps failed" when they were of different kinds, and "1 failed, retried" when a later
 * step made every failure good (T1b). Pure.
 */
import type { ToolKind } from './tool-kind';

const NOUNS: Record<ToolKind, readonly [string, string]> = {
  shell: ['command', 'commands'],
  read: ['read', 'reads'],
  edit: ['edit', 'edits'],
  write: ['edit', 'edits'],
  grep: ['search', 'searches'],
  glob: ['search', 'searches'],
  list: ['listing', 'listings'],
  fetch: ['fetch', 'fetches'],
  'web-search': ['web search', 'web searches'],
  computer: ['step', 'steps'],
  imported: ['tool call', 'tool calls'],
  mcp: ['tool call', 'tool calls'],
  unknown: ['tool call', 'tool calls'],
  subagent: ['sub-agent', 'sub-agents'],
  delegate: ['sub-agent', 'sub-agents'],
  workflow: ['workflow', 'workflows'],
  artifact: ['artifact', 'artifacts'],
  'html-preview': ['tool call', 'tool calls'],
  'artifact-draft': ['draft', 'drafts'],
  'shown-result': ['result', 'results'],
  'move-request': ['hand-off', 'hand-offs'],
  'automation-proposal': ['suggestion', 'suggestions'],
};

export function failureText(failed: readonly ToolKind[], retried: number): string {
  if (!failed.length) return retried ? `${retried} failed, retried` : '';
  const nouns = new Set(failed.map((kind) => NOUNS[kind][0]));
  const [one, many] = nouns.size === 1 ? NOUNS[failed[0]!] : ['step', 'steps'];
  return `${failed.length} ${failed.length === 1 ? one : many} failed`;
}
