import type { AutomationRecommendation as Rec } from '@qlan-ro/mainframe-types';

export function needsCredentials(rec: Rec) {
  return /YOUR_[A-Z_]+|USER:PASSWORD|--header\b|--dsn\b/.test(rec.command);
}
const placeholderOf = (rec: Rec) => rec.command.match(/YOUR_[A-Z_]+/)?.[0];
const secretOf = (placeholder: string) => (placeholder.endsWith('KEY') ? 'key' : 'token');

/** Why Mainframe can't run it, for a step that `needsCredentials`. */
export function credentialNote(rec: Rec) {
  const placeholder = placeholderOf(rec);
  if (!placeholder) return 'Needs your database login, so run it yourself';
  return `Needs your ${secretOf(placeholder)} in place of ${placeholder}, so run it yourself`;
}

export function guidance(rec: Rec) {
  if (rec.targetPath) return 'Merge into ' + rec.targetPath + ' in this project. Keep existing entries.';
  if (rec.category === 'plugins') return 'Run in Claude Code. This applies to all projects.';
  if (rec.category === 'skills') return 'Run in your terminal. This installs the skill for all projects.';
  const placeholder = placeholderOf(rec);
  const fill = placeholder
    ? `Put your ${secretOf(placeholder)} in place of ${placeholder} first. `
    : needsCredentials(rec)
      ? 'Fill in your database connection details first. '
      : '';
  return fill + 'Run in a terminal in this project. Only this checkout changes.';
}
export function setupMessage(rows: Rec[]) {
  const steps = rows
    .filter((r) => !needsCredentials(r) && !r.configuredAt)
    .map((r, i) => {
      const command =
        r.category === 'plugins' ? r.command.replace(/^\/plugin install /gm, 'claude plugin install ') : r.command;
      const where = r.category === 'plugins' ? 'Run in a terminal. This applies to all projects.' : guidance(r);
      return [i + 1 + '. ' + r.title, where, command].join('\n');
    });
  return [
    'Set these up one at a time. Show me each change before making it. Preserve existing settings and merge hook lists. Never request or print credentials.',
    ...steps,
  ].join('\n\n');
}
