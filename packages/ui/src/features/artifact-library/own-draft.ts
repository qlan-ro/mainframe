import type { ArtifactDraftSummary } from '@/lib/api/artifacts';

/** Holds edits nobody else has. True as well when the worker doesn't know which revision was published. */
export const isChanged = ({ revision, publishedRevision }: ArtifactDraftSummary) => revision !== publishedRevision;

/** The draft that an artifact's row and page lead to: of several, the one written last. The others keep their own rows. */
export function draftOf<T extends { draft: ArtifactDraftSummary }>(artifactId: string, drafts: readonly T[]) {
  return drafts
    .filter(({ draft }) => draft.base?.artifactId === artifactId)
    .reduce<T | undefined>((last, d) => (last && last.draft.updatedAt >= d.draft.updatedAt ? last : d), undefined);
}
