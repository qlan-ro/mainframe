/**
 * The rule a modal uses to pick the project it opens on.
 *
 * Order: the project the page is narrowed to, the active session's, the sole
 * one, then nothing. Ids are validated against the live project list — one of a
 * deleted project would otherwise scope a modal to a project the user cannot
 * see or switch away from.
 */

export interface SeedProjectScopeInput {
  pageProjectId?: string | null;
  /** The active session's project, draft-aware, or null when none resolves. */
  sessionProjectId: string | null;
  projects: readonly { id: string }[];
}

export function seedProjectScope({
  pageProjectId = null,
  sessionProjectId,
  projects,
}: SeedProjectScopeInput): string | null {
  const known = (id: string | null): string | null =>
    id !== null && projects.some((project) => project.id === id) ? id : null;

  const sole = projects.length === 1 ? projects[0] : undefined;
  return known(pageProjectId) ?? known(sessionProjectId) ?? sole?.id ?? null;
}
