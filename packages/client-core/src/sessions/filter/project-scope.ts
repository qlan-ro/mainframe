/** The scoped project when exactly one is selected, else null. Consumers with
 *  single-project semantics (draft seeding, modal scope)
 *  share this one definition so they can never disagree about "the" project. */
export function soleProjectId(ids: ReadonlySet<string>): string | null {
  if (ids.size !== 1) return null;
  const [only] = ids;
  return only ?? null;
}

/**
 * What a scope-aware pick list offers when the scope names no single
 * project: the scoped set, or every project when the scope is empty. Shared
 * by Tasks, the Setup Advisor, and any other per-project surface — picking
 * from the result narrows the shared scope (`soloFilterProject`), it never
 * stores a local override.
 */
export function projectsInScopeOrAll<T extends { id: string }>(
  projects: readonly T[],
  scope: ReadonlySet<string>,
): T[] {
  return scope.size === 0 ? [...projects] : projects.filter((p) => scope.has(p.id));
}
