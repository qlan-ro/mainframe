/** Whether a request holds something its card does not already show. */
import type { RequestedEdit } from './requested-edits';

const CHANGE_FIELDS = new Set(['path', 'diff', 'kind']);
const EDIT_FIELDS = ['file_path', 'old_string', 'new_string', 'content', 'replace_all', 'grantRoot'];

const empty = (value: unknown) => value == null || (typeof value === 'string' && !value.trim());

const onlyKnownFields = (change: unknown) =>
  typeof change === 'object' && change !== null && Object.keys(change).every((key) => CHANGE_FIELDS.has(key));

export function hasHiddenDetails(
  details: Record<string, unknown>,
  shown: { command?: string; edits: readonly RequestedEdit[] | null },
): boolean {
  return Object.entries(details).some(([key, value]) => {
    if (empty(value) || (key === 'description' && typeof value === 'string')) return false;
    if (key === 'command') return shown.command === undefined;
    if (!shown.edits) return !(key === 'file_path' && typeof value === 'string');
    if (key === 'changes') return !Array.isArray(value) || !value.every(onlyKnownFields);
    return !EDIT_FIELDS.includes(key);
  });
}
