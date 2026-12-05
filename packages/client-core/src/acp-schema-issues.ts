/** A schema failure's location: zod's issue shape, structural so callers need no zod import. */
export interface SchemaIssue {
  readonly path: readonly PropertyKey[];
}

/**
 * Where a payload failed its schema, never what it held: a notification or a
 * row can carry messages, tool arguments and results, so a log names only the paths.
 */
export function issuePaths(issues: readonly SchemaIssue[] | undefined): string {
  const paths = (issues ?? []).map(({ path }) => path.map(String).join('.') || '(root)');
  return paths.join(', ') || 'unknown';
}
