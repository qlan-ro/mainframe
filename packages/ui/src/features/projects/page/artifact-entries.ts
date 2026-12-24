import { memberNameByMembership } from '../../cloud-team/cloud-errors';
import { draftOf, isChanged } from '../../artifact-library/own-draft';
import type { OwnDraft } from './drafts';
import type { ArtifactTarget } from './open-artifact';
import type { SharedLibrary } from './shared-library';

export interface ArtifactEntry {
  key: string;
  title: string;
  /** Who published which version and whether this person's draft of it moved on, or that nobody else sees it. */
  detail: string;
  at: number;
  own: boolean;
  /** The Cloud project of a published artifact, the local one of a draft. */
  projectId: string;
  target: ArtifactTarget;
}

/** One row per artifact, newest first: the published ones, then the drafts that no published row leads to. */
export function artifactEntries(libraries: readonly SharedLibrary[], drafts: readonly OwnDraft[]): ArtifactEntry[] {
  const merged = new Set<OwnDraft>();
  const published = libraries.flatMap(({ project, artifacts, members }) =>
    artifacts.map((artifact): ArtifactEntry => {
      const by =
        artifact.authorId === project.membershipId ? 'You' : memberNameByMembership(members, artifact.authorId);
      const own = draftOf(artifact.id, drafts);
      if (own) merged.add(own);
      const changed = own && isChanged(own.draft);
      return {
        key: artifact.id,
        title: artifact.title,
        detail: `v${artifact.latestVersion} · ${by}${changed ? ' · Draft changed' : ''}`,
        at: Math.max(Date.parse(artifact.publishedAt), changed ? Date.parse(own.draft.updatedAt) || 0 : 0),
        own: false,
        projectId: project.id,
        target: { shared: project, initialVersion: { artifactId: artifact.id } },
      };
    }),
  );
  const unpublished = drafts.filter((d) => !merged.has(d));
  const own = unpublished.map(({ draft, projectId, source, offline }): ArtifactEntry => ({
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
