/**
 * The rule a modal uses to pick the project it opens on.
 *
 * Order: the active session's project, the sole project, then nothing. The id
 * is validated against the live project list — a session pointing at a deleted
 * project would otherwise scope a modal to a project the user cannot see or
 * switch away from.
 */

export interface SeedProjectScopeInput {
  /** The active session's project, draft-aware, or null when none resolves. */
  sessionProjectId: string | null;
  projects: readonly { id: string }[];
}

export function seedProjectScope({ sessionProjectId, projects }: SeedProjectScopeInput): string | null {
  const known = (id: string | null): string | null =>
    id !== null && projects.some((project) => project.id === id) ? id : null;

  const sole = projects.length === 1 ? projects[0] : undefined;
  return known(sessionProjectId) ?? sole?.id ?? null;
}
