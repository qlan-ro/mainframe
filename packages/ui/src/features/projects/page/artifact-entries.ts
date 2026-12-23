import { memberNameByMembership } from '../../cloud-team/cloud-errors';
import type { OwnDraft } from './drafts';
import type { ArtifactTarget } from './open-artifact';
import type { SharedLibrary } from './shared-library';

export interface ArtifactEntry {
  key: string;
  title: string;
  /** Who published which version, or that nobody else sees it. */
  detail: string;
  at: number;
  own: boolean;
  /** The Cloud project of a published artifact, the local one of a draft. */
  projectId: string;
  target: ArtifactTarget;
}

/** Published artifacts and this person's private drafts as one list, newest first. */
export function artifactEntries(libraries: readonly SharedLibrary[], drafts: readonly OwnDraft[]): ArtifactEntry[] {
  const published = libraries.flatMap(({ project, artifacts, members }) =>
    artifacts.map((artifact): ArtifactEntry => {
      const by =
        artifact.authorId === project.membershipId ? 'You' : memberNameByMembership(members, artifact.authorId);
      return {
        key: artifact.id,
        title: artifact.title,
        detail: `v${artifact.latestVersion} · ${by}`,
        at: Date.parse(artifact.publishedAt),
        own: false,
        projectId: project.id,
        target: { shared: project, initialVersion: { artifactId: artifact.id } },
      };
    }),
  );
  const own = drafts.map(({ draft, projectId, source, offline }): ArtifactEntry => ({
    key: draft.id,
    title: draft.title,
    detail: offline ? 'Private draft · Worker offline' : 'Private draft',
    at: Date.parse(draft.updatedAt) || 0,
    own: true,
    projectId,
    target: { projectId, draftId: draft.id, worker: source.workerId },
  }));
  return [...published, ...own].sort((a, b) => b.at - a.at);
}
